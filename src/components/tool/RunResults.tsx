"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { limits } from "@/config/site";
import { type ToolId, tools } from "@/config/tools";
import type { Peek } from "@/lib/csv/read";
import { formatCount, plural } from "@/lib/format";
import { reads } from "@/lib/recipes/steps";
import { request } from "@/lib/worker/client";
import { countsOf, FileLinks, fileLine, SaveSummary, summaryLines } from "./downloads";
import { TableFrame, Visible } from "./parts";
import type { Result, RunProgress, useRun } from "./useRun";

/** The diagnosis of one file, in the words its tool uses. */
export type Headline = (tool: ToolId, report: unknown) => string;

export function RunBusy({ busy, names, onCancel }: { busy: RunProgress; names: string[]; onCancel(): void }) {
  const what = busy.what === "zipping" ? "Packing the ZIP…" : `Working on file ${formatCount(busy.file + 1)} of ${formatCount(names.length)}…`;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <label className="min-w-0 grow">
        <span className="mb-1 block font-semibold">{what}</span>
        <progress className="block h-3 w-full" value={busy.fraction} max={1} />
        {busy.what === "working" && <span className="mt-1 block font-mono break-all text-quiet">{names[busy.file]}</span>}
      </label>
      <button type="button" className="btn btn-plain" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function textFor(results: Result[], headline: Headline) {
  return results
    .flatMap(({ file, steps, outputs, problem }) => [
      file.name,
      ...(problem ? [`NOT DONE. ${tools[problem.tool].short}: ${problem.message}`] : steps.flatMap((s) => [`${tools[s.tool].short}: ${headline(s.tool, s.report)}`, ...summaryLines(s.summary), ...s.notes.map((n) => `- CHECK: ${n}`)])),
      ...outputs.map((o) => `Made ${fileLine(o)}`),
      "",
    ])
    .join("\n");
}

export function RunResults({ run, results, name, headline, extra, openAlone }: { run: ReturnType<typeof useRun>; results: Result[]; name: string; headline: Headline; extra?: ReactNode; openAlone?(file: File): void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [results]);
  const files = results.flatMap((r) => r.outputs);
  const done = results.filter((r) => !r.problem).length;
  const canZip = files.reduce((sum, f) => sum + f.blob.size, 0) <= limits.zipBytes;
  const text = textFor(results, headline);
  return (
    <div data-testid="results">
      <h2 ref={heading} tabIndex={-1} className="text-xl outline-none">
        {done === results.length ? (done === 1 ? "Your file is ready" : `All ${formatCount(done)} files are ready`) : `${formatCount(done)} of ${plural(results.length, "file")} ${done === 1 ? "is" : "are"} ready`}
      </h2>
      {done < results.length && <p className="mt-2 max-w-[60ch]">Nothing was made for the {results.length - done === 1 ? "other one" : "others"}, because these settings don’t fit. The reasons are below.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {files.length > 1 && canZip && (
          <button type="button" className="btn btn-main" disabled={run.busy !== null} onClick={() => void run.zip(files, `${name}.zip`, text)}>
            {`Download all as a ZIP (${plural(files.length, "file")})`}
          </button>
        )}
        {files.length === 1 && (
          <a href={files[0].url} download={files[0].name} className="btn btn-main">
            Download the result
          </a>
        )}
        <SaveSummary text={text} name={`${name}-summary.txt`} />
        {extra}
      </div>
      {files.length > 1 && !canZip && <p className="mt-3 text-quiet">These files are too big for one ZIP, so save them one at a time.</p>}
      <ul className="mt-5 divide-y divide-rule rounded-md border border-rule">
        {results.map((result, i) => (
          <OneFile key={i} result={result} headline={headline} openAlone={openAlone} />
        ))}
      </ul>
    </div>
  );
}

function OneFile({ result: { file, steps, outputs, look, problem }, headline, openAlone }: { result: Result; headline: Headline; openAlone?(file: File): void }) {
  return (
    <li className="p-4">
      <h3 className="font-mono text-base break-all">{file.name}</h3>
      {problem ? (
        <div className="mt-2 border-l-4 border-was bg-was-bg px-3 py-2 text-was">
          <p>
            <strong>Not done:</strong> {tools[problem.tool].short}. {problem.message}
          </p>
          {openAlone && (
            <button type="button" className="btn-link" onClick={() => openAlone(file)}>
              Open this file by itself
            </button>
          )}
        </div>
      ) : (
        <>
          <ol className="mt-1 space-y-3">
            {steps.map((step, i) => (
              <li key={i}>
                <p>
                  {steps.length > 1 && <strong>{tools[step.tool].short}: </strong>}
                  {headline(step.tool, step.report)}
                </p>
                <p className="text-quiet">
                  {countsOf(step.summary).filter(([, n], j) => n || !j).map(([label, n]) => `${label}: ${formatCount(n)}`).join(". ")}
                </p>
                {step.notes.length + step.summary.notes.length > 0 && (
                  <ul className="mt-1 max-w-[68ch] list-disc pl-6">
                    {step.notes.map((note) => <li key={note} className="text-care"><strong>Check:</strong> {note}</li>)}
                    {step.summary.notes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          {look && <Look before={reads[steps[0].tool] === "csv" ? file : null} after={look} />}
          <FileLinks files={outputs} />
        </>
      )}
    </li>
  );
}

const ROWS = 5;
const WIDE = 12;

/** The first rows, read only when asked for. */
function Look({ before, after }: { before: Blob | null; after: Blob }) {
  const [tables, setTables] = useState<[string, Peek][] | null>(null);
  const load = async () => {
    if (tables) return;
    const wanted: [string, Blob][] = [...(before ? [["Before", before] as [string, Blob]] : []), ["After", after]];
    const found = await Promise.all(wanted.map(async ([label, blob]) => [label, await request<Peek>({ op: "peek", blob, read: {}, rows: ROWS }).promise] as [string, Peek])).catch(() => null);
    setTables(found);
  };
  return (
    <details className="mt-3" onToggle={(e) => e.currentTarget.open && void load()}>
      <summary className="w-fit py-1 font-semibold">Look at the first rows</summary>
      {tables?.map(([label, { columns, rows }]) => (
        <div key={label} className="mt-2">
          <p className="mb-1 font-semibold">{label}</p>
          <TableFrame label={`${label}: first rows`} tall={false}>
            <table className="grid-table">
              <thead>
                <tr>{columns.slice(0, WIDE).map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((cells, r) => (
                  <tr key={r}>{cells.slice(0, WIDE).map((cell, i) => <td key={i}><Visible text={cell.slice(0, 200)} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        </div>
      ))}
    </details>
  );
}
