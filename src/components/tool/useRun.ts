"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CancelledError } from "@/lib/errors";
import { type FileDone, type Job, runSteps } from "@/lib/recipes/run";
import type { Step } from "@/lib/recipes/steps";
import { CLEAR_EVENT } from "@/lib/work";
import { request, type Running } from "@/lib/worker/client";
import type { Request } from "@/lib/worker/protocol";
import { type Ready, save } from "./downloads";

export type Result = Omit<FileDone, "outputs"> & { outputs: Ready[] };

export interface RunProgress {
  what: "working" | "zipping";
  /** The file being worked on, from 0. */
  file: number;
  fraction: number;
}

/** Runs steps on many files, and holds the results until something changes. */
export function useRun() {
  const [busy, setBusy] = useState<RunProgress | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const running = useRef<Running<unknown> | null>(null);
  const urls = useRef<string[]>([]);

  const stop = useCallback(() => {
    turn.current++;
    running.current?.cancel();
    running.current = null;
    setBusy(null);
  }, []);

  const clear = useCallback(() => {
    stop();
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
    setResults(null);
    setError(null);
  }, [stop]);

  const ask = <T,>(body: Request, onProgress?: (fraction: number) => void) => {
    const job = request<T>(body, onProgress);
    if (body.op !== "forget") running.current = job;
    return job.promise;
  };

  const fail = (e: unknown) => {
    if (!(e instanceof CancelledError)) setError(e instanceof Error ? e.message : "Something went wrong. Your original files are untouched.");
  };

  const start = async (jobs: Job[], steps: Step[]) => {
    clear();
    const mine = turn.current;
    const current = () => mine === turn.current;
    setBusy({ what: "working", file: 0, fraction: 0 });
    try {
      const done = await runSteps(ask, jobs, steps, (file, fraction) => current() && setBusy({ what: "working", file, fraction }), () => !current());
      if (!current()) return false;
      setResults(
        done.map((result) => ({
          ...result,
          outputs: result.outputs.map((output) => {
            const url = URL.createObjectURL(output.blob);
            urls.current.push(url);
            return { ...output, url };
          }),
        })),
      );
      return true;
    } catch (e) {
      if (current()) fail(e);
      return false;
    } finally {
      if (current()) setBusy(null);
    }
  };

  const zip = async (files: Ready[], name: string, summary: string) => {
    const mine = turn.current;
    setBusy({ what: "zipping", file: 0, fraction: 0 });
    try {
      const plain = files.map(({ name, blob, rows }) => ({ name, blob, rows }));
      const blob = await ask<Blob>({ op: "zip", files: plain, summary }, (fraction) => mine === turn.current && setBusy({ what: "zipping", file: 0, fraction }));
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      save({ url, name });
    } catch (e) {
      fail(e);
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  };

  useEffect(() => {
    window.addEventListener(CLEAR_EVENT, clear);
    return () => {
      window.removeEventListener(CLEAR_EVENT, clear);
      clear();
    };
  }, [clear]);

  return { busy, results, error, start, stop, clear, zip };
}
