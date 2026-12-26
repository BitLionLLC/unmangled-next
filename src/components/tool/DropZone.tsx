"use client";

import { useEffect, useId, useRef, useState } from "react";
import { limits, site } from "@/config/site";
import { formatCount } from "@/lib/format";

/** For tools that work on more than one file. */
export interface Several {
  least: number;
  most: number;
  /** What each file is, when their order matters. */
  roles?: [string, string];
  /** The files are two versions of one list, so the older one goes first. */
  byAge?: boolean;
  /** The button that trades the two places. */
  swap?: string;
}

/** For tools that read something other than a CSV. */
export interface Input {
  /** Fits "Drop your ___ here" and "Choose a ___ file". */
  name: string;
  /** Replaces "Drop your ___ here". */
  prompt?: string;
  /** A line under the prompt. */
  hint?: string;
  /** The article, when it isn't "a". */
  article?: "an";
  accept: string;
  /** Label for the box to paste into. */
  paste: string;
  /** Name for pasted text. */
  pastedAs: string;
}

const ACCEPT = ".csv,.tsv,.txt,.tab,text/csv,text/plain,text/tab-separated-values";
const WORKBOOKS = ".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The file types to offer when choosing a file. */
export const acceptFor = (reads?: Input, workbooks = false) => reads?.accept ?? (workbooks ? `${ACCEPT},${WORKBOOKS}` : ACCEPT);

export const MORE_LABEL = "Choose more files for the same settings";

/** Checks how many files were chosen. Two dropped at once are put in order of age, since a newer version is usually the later one. */
function accept(files: File[], have: number, several: Several | undefined, onFiles: (files: File[]) => void, onError: (message: string) => void) {
  if (!files.length) return;
  const most = several?.most ?? limits.batchFiles;
  if (have + files.length > most) return onError(`This tool takes up to ${most} files at once.`);
  onFiles(several?.byAge ? files.sort((a, b) => a.lastModified - b.lastModified) : files);
}

export function AddFile({ several, have, reads, workbooks, children, onFiles, onError }: { several?: Several; have: number; reads?: Input; workbooks: boolean; children: string; onFiles(files: File[]): void; onError(message: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={acceptFor(reads, workbooks)}
        className="sr-only"
        tabIndex={-1}
        aria-label={several ? "Choose more CSV files" : MORE_LABEL}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          accept(files, have, several, onFiles, onError);
        }}
      />
      <button type="button" className="btn-link" onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  );
}

export function DropZone({
  onFiles,
  onError,
  sample,
  unlocked,
  several,
  pending,
  newest,
  onPending,
  reads,
  workbooks,
  free,
}: {
  onFiles(files: File[]): void;
  onError(message: string): void;
  sample(): File[];
  unlocked: boolean;
  several?: Several;
  /** Files already chosen, waiting for more. */
  pending: File[];
  /** The waiting file is the newer one, because another tool just made it. */
  newest: boolean;
  onPending(files: File[]): void;
  reads?: Input;
  /** The tool also opens Excel workbooks. */
  workbooks?: boolean;
  /** The tool never needs a pass. */
  free?: boolean;
}) {
  const waiting = several ? pending : [];
  const have = waiting.length;
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  // Catch drops anywhere on the page. Otherwise a near miss makes the browser open the file.
  useEffect(() => {
    let depth = 0;
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (hasFile(e) && ++depth) setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (hasFile(e) && --depth <= 0) setOver(false);
    };
    const hover = (e: DragEvent) => {
      if (hasFile(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      accept([...e.dataTransfer!.files], have, several, onFiles, onError);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", hover);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", hover);
      window.removeEventListener("drop", drop);
    };
  }, [onFiles, onError, several, have]);

  const usePasted = () => {
    const value = text.current?.value ?? "";
    if (!value.trim()) return onError(reads ? "Paste some text first." : "Paste some rows first, including the header row.");
    text.current!.value = "";
    onFiles([new File([value], reads?.pastedAs ?? (have ? `pasted-${have + 1}.csv` : "pasted.csv"), { type: reads ? "text/plain" : "text/csv" })]);
  };

  const prompt = !several
    ? (reads?.prompt ?? `Drop your ${reads?.name ?? "CSV"} here`)
    : several.roles
      ? have ? `Now add the ${several.roles[newest ? 0 : 1].toLowerCase()}` : `Drop both CSVs here, or the ${several.roles[0].toLowerCase()} first`
      : have ? "Add another CSV" : "Drop your CSVs here";

  return (
    <div className="p-4 sm:p-6">
      {have > 0 && (
        <ul className="mb-4 divide-y divide-rule rounded-md border border-rule" aria-label="Files so far">
          {waiting.map((file, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
              <span className="min-w-0 break-all">
                {several?.roles && `${several.roles[newest ? 1 : i]}: `}
                <span className="font-mono">{file.name}</span>
              </span>
              <button type="button" className="btn-link" aria-label={`Remove ${file.name}`} onClick={() => onPending(waiting.filter((_, j) => j !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className={`drop flex min-h-64 flex-col items-center justify-center gap-4 rounded-md border-2 border-dashed px-4 py-8 text-center ${over ? "border-action bg-now-bg" : "border-edge bg-page"}`}
      >
        <p className="text-2xl font-bold">{over ? "Let go to check" : prompt}</p>
        {(reads?.hint ?? workbooks) && <p className="max-w-[48ch] text-quiet">{reads?.hint ?? "Excel workbooks (.xlsx) work too."}</p>}
        <input
          ref={input}
          id={id}
          type="file"
          multiple
          accept={acceptFor(reads, workbooks)}
          className="sr-only"
          tabIndex={-1}
          aria-label={several ? "Choose CSV files" : reads ? `Choose ${reads.article ?? "a"} ${reads.name} file` : "Choose a CSV file"}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            accept(files, have, several, onFiles, onError);
          }}
        />
        <button type="button" className="btn btn-main text-lg" onClick={() => input.current?.click()}>
          {several ? "Choose files" : "Choose a file"}
        </button>
        <p className="flex flex-wrap justify-center gap-x-6 gap-y-1">
          <button type="button" className="btn-link" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            Paste text instead
          </button>
          <button type="button" className="btn-link" onClick={() => (have ? onPending(sample()) : onFiles(sample()))}>
            Try sample data
          </button>
        </p>
      </div>
      {pasting && (
        <div className="mt-4">
          <label htmlFor={`${id}-text`} className="mb-1 block font-semibold">
            {reads?.paste ?? "Paste your rows, including the header"}
          </label>
          <textarea
            ref={text}
            id={`${id}-text`}
            rows={6}
            spellCheck={false}
            autoComplete="off"
            className="field w-full py-2 font-mono text-[0.9375rem]"
          />
          <button type="button" className="btn btn-plain mt-2" onClick={usePasted}>
            Check this text
          </button>
        </div>
      )}
      <p className="mt-4 text-quiet">
        {several ? "Your files stay" : "Your file stays"} on this device.{" "}
        {free
          ? "This tool is free, with no limit on downloads. You can drop several files at once."
          : unlocked
          ? `Your license is active, so downloads have no row limit${several ? "" : ", and you can drop several files at once"}.`
          : `Checking and previewing are free for any size, and so are downloads up to ${formatCount(site.freeRows)} rows. ${several ? "Bigger downloads need" : "Bigger downloads, or fixing several files at once, need"} a $${site.pass.priceUsd} pass.`}
      </p>
    </div>
  );
}
