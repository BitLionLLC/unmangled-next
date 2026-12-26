"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolId } from "@/config/tools";
import { CancelledError } from "@/lib/errors";
import { takeHandOff } from "@/lib/handoff";
import type { Step } from "@/lib/recipes/steps";
import { CLEAR_EVENT, clearWork, loadWork } from "@/lib/work";
import type { ExportResult, OutputFile, Summary } from "@/lib/tools/types";
import { request, type Running, warmWorker } from "@/lib/worker/client";
import type { AnalyzeOptions } from "@/lib/worker/protocol";
import { type Ready, save } from "./downloads";

export interface Loaded<Report, Options, Preview> {
  files: File[];
  read: AnalyzeOptions;
  report: Report;
  options: Options;
  preview: Preview;
}

export interface Busy {
  what: "reading" | "building" | "zipping";
  fraction: number;
}

export interface Delivered {
  files: Ready[];
  summary: Summary;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Your original file is untouched.";

interface Start<Options> {
  saved?: Options;
  previous?: Options;
  passedOn?: boolean;
  extra?: File[];
  before?: Step[];
  why?: string | null;
}

export function useTool<Report, Options, Preview>(tool: ToolId, initialOptions: (report: Report, previous?: Options) => Options, least = 1) {
  const [loaded, setLoaded] = useState<Loaded<Report, Options, Preview> | null>(null);
  /** Files waiting for others to join them, in tools that need more than one. */
  const [pending, setPending] = useState<File[]>([]);
  /** The waiting file came from another tool, so it is newer than whatever joins it. */
  const [passedOn, setPassedOn] = useState(false);
  /** More files that will get the same settings. */
  const [extra, setExtra] = useState<File[]>([]);
  /** Steps in other tools that made the open file. */
  const [before, setBefore] = useState<Step[]>([]);
  /** Why the home page opened this tool, while its file is on screen. */
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [delivered, setDelivered] = useState<Delivered | null>(null);
  const running = useRef<Running<unknown> | null>(null);
  const urls = useRef<string[]>([]);
  const optionsRef = useRef<Options | null>(null);
  const turn = useRef(0);

  const dropResults = useCallback(() => {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
    setDelivered(null);
  }, []);

  const track = useCallback(async <T,>(what: Busy["what"], start: (progress: (f: number) => void) => Running<T>) => {
    running.current?.cancel();
    setError(null);
    setBusy({ what, fraction: 0 });
    const job = start((fraction) => setBusy({ what, fraction }));
    running.current = job;
    try {
      return await job.promise;
    } catch (e) {
      if (!(e instanceof CancelledError)) setError(messageOf(e));
      return null;
    } finally {
      if (running.current === job) {
        running.current = null;
        setBusy(null);
      }
    }
  }, []);

  const load = useCallback(
    async (files: File[], read: AnalyzeOptions = {}, start: Start<Options> = {}) => {
      const mine = ++turn.current;
      dropResults();
      setRestored(start.saved !== undefined);
      setPending(files);
      setPassedOn(start.passedOn ?? false);
      // Reading the same file another way keeps both of these.
      if (!start.previous || start.extra) setExtra(start.extra ?? []);
      if (!start.previous || start.before) setBefore(start.before ?? []);
      if (!start.previous) setWhy(start.why ?? null);
      if (files.length < least) return setLoaded(null);
      // Reading the same files another way keeps the screen in place while the work runs.
      setLoaded((now) => (start.previous && now ? { ...now, read } : null));
      const report = await track<Report>("reading", (progress) => request({ op: "analyze", tool, files, read }, progress));
      if (mine !== turn.current) return;
      if (!report) return setLoaded(null);
      const options = start.saved ?? initialOptions(report, start.previous);
      optionsRef.current = options;
      try {
        const preview = await request<Preview>({ op: "preview", tool, options }).promise;
        if (mine === turn.current) setLoaded({ files, read, report, options, preview });
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [dropResults, initialOptions, least, tool, track],
  );

  const setOptions = useCallback(
    async (options: Options) => {
      dropResults();
      optionsRef.current = options;
      setLoaded((now) => now && { ...now, options });
      try {
        const preview = await request<Preview>({ op: "preview", tool, options }).promise;
        // Ignore an answer that a newer change has overtaken.
        if (optionsRef.current === options) setLoaded((now) => now && { ...now, preview });
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [dropResults, tool],
  );

  const run = useCallback(
    (now: Loaded<Report, Options, Preview>, maxRows: number) =>
      track<ExportResult>("building", (progress) =>
        request(
          {
            op: "run",
            tool,
            options: now.options,
            fileName: now.files[0].name,
            maxRows,
          },
          progress,
        ),
      ),
    [tool, track],
  );

  const addUrl = (file: OutputFile) => {
    const url = URL.createObjectURL(file.blob);
    urls.current.push(url);
    return { ...file, url };
  };

  const deliver = async (maxRows: number) => {
    if (!loaded) return;
    dropResults();
    const result = await run(loaded, maxRows);
    if (!result) return;
    const files = result.files.map(addUrl);
    setDelivered({ files, summary: result.summary });
    if (files.length === 1) save(files[0]);
    // The finished files stay available in this tab, but nothing stays behind in the browser.
    if (maxRows === Infinity) void clearWork();
  };

  const zip = async (name: string, summary: string) => {
    if (!delivered) return;
    const files = delivered.files.map(({ name, blob, rows }) => ({ name, blob, rows }));
    const blob = await track<Blob>("zipping", (progress) => request({ op: "zip", files, summary }, progress));
    if (blob) save(addUrl({ name, blob, rows: null }));
  };

  const reset = useCallback(() => {
    turn.current++;
    running.current?.cancel();
    dropResults();
    setLoaded(null);
    setPending([]);
    setExtra([]);
    setBefore([]);
    setWhy(null);
    setError(null);
  }, [dropResults]);

  useEffect(() => {
    warmWorker();
    let gone = false;
    const timer = setTimeout(() => {
      const passed = takeHandOff(tool);
      if (passed) {
        const { files, made, steps, why } = passed;
        // Tools for one file give the rest the same settings.
        const together = least > 1 ? files : files.slice(0, 1);
        return void load(together, {}, { passedOn: made, before: steps, why, extra: files.slice(together.length) });
      }
      void loadWork(tool).then((work) => {
        if (work && !gone) void load(work.files, work.read, { saved: work.options as Options, extra: work.extra, before: work.before });
      });
    });
    return () => {
      gone = true;
      clearTimeout(timer);
      running.current?.cancel();
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
    };
  }, [least, load, tool]);

  useEffect(() => {
    window.addEventListener(CLEAR_EVENT, reset);
    return () => window.removeEventListener(CLEAR_EVENT, reset);
  }, [reset]);

  return { restored, loaded, pending, passedOn, extra, setExtra, before, why, busy, error, setError, delivered, load, setOptions, run, deliver, zip, reset, cancel: () => running.current?.cancel() };
}
