"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toolGroups, toolList, toolPath } from "@/config/tools";
import { CancelledError } from "@/lib/errors";
import { formatCount } from "@/lib/format";
import { handOff } from "@/lib/handoff";
import { useLicense } from "@/lib/license";
import { CLEAR_EVENT } from "@/lib/work";
import type { Detected } from "@/lib/tools/detect";
import { request, type Running, warmWorker } from "@/lib/worker/client";
import { DropZone, type Input } from "./DropZone";
import { ToolChoices } from "./ToolChoices";

/** Offers every file, because a broken one may have any ending, or none. */
const anything: Input = { name: "data", prompt: "Drop any broken data file here", hint: "CSV, Excel, JSON, XML, Base64, EDI, or bank files. We’ll find the problem and open the right tool.", accept: "", paste: "Paste the contents of your file", pastedAs: "pasted.txt" };

const csvTools = toolGroups[0].tools;

const sample = () => [
  new File(["id,name,city\n1,ZoÃ« Brandt,ZÃ¼rich\n2,JosÃ© Ruiz,MÃ¡laga\n3,Ada Park,Boston\n4,FranÃ§ois Petit,OrlÃ©ans\n"], "sample-customers.csv", { type: "text/csv" }),
];

/** The home page's drop zone: finds out what is wrong with a file and opens the tool for it. */
export function AnyFile() {
  const router = useRouter();
  const license = useLicense();
  const [fraction, setFraction] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Files that are fine as far as we can tell, or that only the visitor can decide about. */
  const [undecided, setUndecided] = useState<{ files: File[]; found: "nothing" | "several" } | null>(null);
  const running = useRef<Running<Detected> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Get everything ready now, so a file can be checked and opened without a connection.
  useEffect(() => {
    warmWorker();
    for (const { id } of toolList) router.prefetch(toolPath(id));
    return () => running.current?.cancel();
  }, [router]);
  useEffect(() => heading.current?.focus(), [undecided]);
  useEffect(() => {
    const clear = () => {
      running.current?.cancel();
      setUndecided(null);
      setError(null);
    };
    window.addEventListener(CLEAR_EVENT, clear);
    return () => window.removeEventListener(CLEAR_EVENT, clear);
  }, []);

  const check = useCallback(
    async (files: File[], alike = false) => {
      running.current?.cancel();
      setError(null);
      setUndecided(null);
      setFraction(0);
      const job = request<Detected>({ op: "detect", files, alike }, setFraction);
      running.current = job;
      try {
        const result = await job.promise;
        if (result.found === "tool") {
          handOff(result.tool, files, { why: result.why });
          return router.push(toolPath(result.tool));
        }
        setUndecided({ files, found: result.found });
      } catch (e) {
        if (!(e instanceof CancelledError)) setError(e instanceof Error ? e.message : "Something went wrong. Your original file is untouched.");
      }
      if (running.current === job) setFraction(null);
    },
    [router],
  );
  const onFiles = useCallback((files: File[]) => void check(files), [check]);

  return (
    <div className="rounded-lg border border-edge bg-sheet" data-testid="any-file">
      <p className="sr-only" role="status">{fraction !== null ? "Looking for the problem…" : ""}</p>
      {error && (
        <div role="alert" className="m-4 rounded-md border border-was bg-was-bg p-4 text-was sm:m-6">
          <strong>That didn’t work.</strong> {error}
        </div>
      )}
      {fraction !== null ? (
        <div className="flex min-h-64 flex-wrap items-center gap-4 p-5 sm:px-6">
          <label className="grow">
            <span className="mb-1 block font-semibold">Looking for the problem… {Math.round(fraction * 100)}%</span>
            <progress className="block h-3 w-full" value={fraction} max={1} />
          </label>
          <button type="button" className="btn btn-plain" onClick={() => running.current?.cancel()}>
            Cancel
          </button>
        </div>
      ) : undecided ? (
        <div className="p-5 sm:p-6">
          <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none">
            {undecided.found === "several" ? `What do you want to do with these ${formatCount(undecided.files.length)} files?` : "We didn’t find a problem in this file"}
          </h2>
          {undecided.found === "several" ? (
            <>
              <ToolChoices files={undecided.files} tools={["merge", "compare", "lookup"]} />
              <button type="button" className="btn btn-plain" onClick={() => void check(undecided.files, true)}>
                Find the problem and fix them all the same way
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 max-w-[60ch]">
                Its rows line up, its text reads correctly, and Excel can open it without changing a value. If something else is wrong, choose a tool to open it in.
              </p>
              <ToolChoices files={undecided.files} tools={csvTools} />
            </>
          )}
          <p className="mt-4">
            <button type="button" className="btn-link" onClick={() => setUndecided(null)}>
              Use a different file
            </button>
          </p>
        </div>
      ) : (
        <DropZone onFiles={onFiles} onError={setError} sample={sample} unlocked={license?.active ?? false} pending={[]} newest={false} onPending={onFiles} reads={anything} />
      )}
    </div>
  );
}
