"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { limits, site } from "@/config/site";
import { type ToolId, toolPath, tools } from "@/config/tools";
import { baseName, formatBytes, formatCount, plural } from "@/lib/format";
import { handOff } from "@/lib/handoff";
import type { FileFacts } from "@/lib/tools/types";
import type { AnalyzeOptions } from "@/lib/worker/protocol";
import { useLicense } from "@/lib/license";
import type { SavedWork } from "@/lib/work";
import { BuyButton } from "../license/BuyButton";
import { when } from "../license/LicensePanel";
import { DropZone } from "./DropZone";
import { ReadSettings } from "./ReadSettings";
import { type Delivered, type Loaded, useTool } from "./useTool";

export interface Finding {
  tone: "problem" | "care" | "ok";
  text: ReactNode;
}

export interface ToolUi<Report extends { facts: FileFacts }, Options, Preview> {
  id: ToolId;
  sample(): File;
  initialOptions(report: Report): Options;
  /** The one-sentence diagnosis. */
  headline(report: Report): string;
  findings(report: Report): Finding[];
  Settings(props: SettingsProps<Report, Options, Preview>): ReactNode;
  Preview(props: { report: Report; options: Options; preview: Preview }): ReactNode;
  /** Reason the download isn't possible yet, if any. */
  blocked(report: Report, preview: Preview): string | null;
  /** Rows the full download would contain. */
  outputRows(report: Report, preview: Preview): number;
  /** Fits "Download all 48,201 ___". */
  rowsNoun: string;
  /** The single most useful next tool. "original" passes the visitor's own file along. */
  next(report: Report): { to: ToolId; text: string; pass: "result" | "original" };
}

export interface SettingsProps<Report, Options, Preview> {
  report: Report;
  options: Options;
  preview: Preview;
  setOptions(options: Options): void;
  reread(read: AnalyzeOptions): void;
}

const toneStyle = {
  problem: "border-was bg-was-bg text-was",
  care: "border-care bg-care-bg text-care",
  ok: "border-now bg-now-bg text-now",
};
const toneLabel = { problem: "Problem", care: "Check", ok: "Good" };

export function ToolShell<Report extends { facts: FileFacts }, Options, Preview>({
  ui,
}: {
  ui: ToolUi<Report, Options, Preview>;
}) {
  const tool = useTool<Report, Options, Preview>(ui.id, ui.initialOptions);
  const { loaded, busy, error, delivered, restored } = tool;
  const license = useLicense();
  const heading = useRef<HTMLHeadingElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const file = loaded?.file;

  // Move keyboard and screen reader users to what just appeared.
  useEffect(() => heading.current?.focus(), [file]);
  useEffect(() => done.current?.focus(), [delivered]);

  return (
    <div className="rounded-lg border border-edge bg-sheet" data-testid="tool">
      <p className="sr-only" role="status">
        {busy ? busyText[busy.what] : delivered ? "Your download is ready." : loaded ? "Finished checking the file." : ""}
      </p>
      {error && (
        <div role="alert" className="m-4 rounded-md border border-was bg-was-bg p-4 text-was sm:m-6">
          <strong>That didn’t work.</strong> {error}
        </div>
      )}
      {busy && (
        <div className="flex flex-wrap items-center gap-4 border-b border-rule p-5 sm:px-6">
          <label className="grow">
            <span className="mb-1 block font-semibold">
              {busyText[busy.what]} {Math.round(busy.fraction * 100)}%
            </span>
            <progress className="block h-3 w-full" value={busy.fraction} max={1} />
          </label>
          <button type="button" className="btn btn-plain" onClick={tool.cancel}>
            Cancel
          </button>
        </div>
      )}
      {!loaded && !busy && <DropZone onFile={(f) => void tool.load(f)} onError={tool.setError} sample={ui.sample} unlocked={license?.active ?? false} />}
      {loaded && (
        <>
          <FileBar loaded={loaded} onReset={tool.reset} onReread={(read) => void tool.load(loaded.file, read)} />
          {restored && (
            <p className="border-b border-rule bg-now-bg px-5 py-3 text-now sm:px-6">Your file and settings are back as you left them.</p>
          )}
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none sm:text-3xl" data-testid="diagnosis">
              {ui.headline(loaded.report)}
            </h2>
            <ul className="mt-4 space-y-2">
              {[...ui.findings(loaded.report), ...readingFindings(loaded.report.facts)].map((finding, i) => (
                <li key={i} className={`border-l-4 px-3 py-2 ${toneStyle[finding.tone]}`}>
                  <strong>{toneLabel[finding.tone]}:</strong> {finding.text}
                </li>
              ))}
            </ul>
          </section>
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 className="mb-4 text-xl">Adjust the fix</h2>
            <ui.Settings
              report={loaded.report}
              options={loaded.options}
              preview={loaded.preview}
              setOptions={(options) => void tool.setOptions(options)}
              reread={(read) => void tool.load(loaded.file, { ...loaded.read, ...read })}
            />
          </section>
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 className="mb-4 text-xl">Preview</h2>
            <ui.Preview report={loaded.report} options={loaded.options} preview={loaded.preview} />
          </section>
          <section className="p-5 sm:p-6">
            {delivered ? (
              <Done
                ref={done}
                delivered={delivered}
                base={baseName(loaded.file.name)}
                onZip={(name, summary) => void tool.zip(name, summary)}
                next={<NextStep ui={ui} loaded={loaded} delivered={delivered} run={tool.run} />}
              />
            ) : (
              <DownloadPanel
                rows={ui.outputRows(loaded.report, loaded.preview)}
                noun={ui.rowsNoun}
                blocked={ui.blocked(loaded.report, loaded.preview)}
                disabled={busy !== null}
                unlocked={license?.active ? (license.plan === "pass" ? `Your pass is active until ${when(license.expiresAt)}.` : "Pro is active.") : null}
                work={{ tool: ui.id, file: loaded.file, read: loaded.read, options: loaded.options }}
                onDownload={(max) => void tool.deliver(max)}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

const busyText = { reading: "Checking your file…", building: "Building your download…", zipping: "Packing the ZIP…" };

function readingFindings(facts: FileFacts): Finding[] {
  const findings: Finding[] = [];
  if (facts.encodingGuessed)
    findings.push({
      tone: "care",
      text: "This file doesn’t say how its text is encoded. Check that accented letters look right below. If they don’t, change “Read as” above.",
    });
  if (facts.blankLines)
    findings.push({ tone: "care", text: `${plural(facts.blankLines, "blank line")} will be left out of the download.` });
  return findings;
}

function FileBar<R extends { facts: FileFacts }, O, P>({
  loaded,
  onReset,
  onReread,
}: {
  loaded: Loaded<R, O, P>;
  onReset(): void;
  onReread(read: AnalyzeOptions): void;
}) {
  const { file, report, read } = loaded;
  return (
    <div className="border-b border-rule px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="min-w-0 break-words">
          <strong className="font-mono">{file.name}</strong>{" "}
          <span className="text-quiet">
            {formatBytes(file.size)}, {plural(report.facts.rows, "row")}, {plural(report.facts.columns.length, "column")}
          </span>
        </p>
        <button type="button" className="btn-link" onClick={onReset}>
          Use a different file
        </button>
      </div>
      <ReadSettings facts={report.facts} read={read} onChange={onReread} />
    </div>
  );
}

function DownloadPanel({
  rows,
  noun,
  blocked,
  disabled,
  unlocked,
  work,
  onDownload,
}: {
  rows: number;
  noun: string;
  blocked: string | null;
  disabled: boolean;
  /** Says what the license allows, or null without one. */
  unlocked: string | null;
  work: SavedWork;
  onDownload(maxRows: number): void;
}) {
  const all = `Download all ${formatCount(rows)} ${noun}`;
  if (blocked)
    return (
      <>
        <h2 className="mb-2 text-xl">Download</h2>
        <p className="text-was" role="alert">{blocked}</p>
      </>
    );
  if (rows <= site.freeRows || unlocked)
    return (
      <>
        <h2 className="mb-3 text-xl">Download</h2>
        <button type="button" className="btn btn-main" disabled={disabled} onClick={() => onDownload(Infinity)}>
          {all}
        </button>
        <p className="mt-3 text-quiet">
          {rows > site.freeRows && unlocked} You get a new file. Your original stays as it is.
        </p>
      </>
    );
  return (
    <>
      <h2 className="mb-2 text-xl">
        {all} for ${site.pass.priceUsd}
      </h2>
      <p className="mb-4 max-w-[60ch]">
        One payment gives you {site.pass.hours} hours of downloads with no row limit, in every tool. It doesn’t renew.
        Your work is kept in this browser while you pay, and deleted after you download it or after 24 hours.
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <BuyButton plan="pass" from={toolPath(work.tool)} work={work}>
          Pay ${site.pass.priceUsd} and download
        </BuyButton>
        <button type="button" className="btn btn-plain" disabled={disabled} onClick={() => onDownload(site.freeRows)}>
          Download the first {formatCount(site.freeRows)} rows free
        </button>
      </div>
      <p className="mt-4 text-quiet">
        Need this every month, or already have a license key? <Link href="/pricing">See Pro and enter a key</Link>.
      </p>
    </>
  );
}

function summaryText({ files, summary }: Delivered) {
  return [
    `Rows read: ${formatCount(summary.read)}`,
    `Rows changed: ${formatCount(summary.changed)}`,
    `Rows removed: ${formatCount(summary.removed)}`,
    `Rows skipped: ${formatCount(summary.skipped)}`,
    `Rows written: ${formatCount(summary.written)}`,
    "",
    ...summary.notes.map((note) => `- ${note}`),
    "",
    ...files.map((file) => `${file.name}: ${plural(file.rows, "row")}`),
    "",
  ].join("\n");
}

function Done({
  ref,
  delivered,
  base,
  onZip,
  next,
}: {
  ref: React.Ref<HTMLHeadingElement>;
  delivered: Delivered;
  base: string;
  onZip(name: string, summary: string): void;
  next: ReactNode;
}) {
  const { files, summary } = delivered;
  const many = files.length > 1;
  const canZip = files.reduce((sum, f) => sum + f.blob.size, 0) <= limits.zipBytes;
  const counts = [
    ["Read", summary.read],
    ["Changed", summary.changed],
    ["Removed", summary.removed],
    ["Skipped", summary.skipped],
    ["Written", summary.written],
  ] as const;
  return (
    <>
      <h2 ref={ref} tabIndex={-1} className="text-xl outline-none">
        {many ? `Your ${formatCount(files.length)} files are ready` : "Your file has been downloaded"}
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-5" data-testid="summary">
        {counts.map(([label, value]) => (
          <div key={label} className="bg-sheet px-4 py-3">
            <dt className="text-quiet">Rows {label.toLowerCase()}</dt>
            <dd className="font-mono text-xl">{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
      {summary.notes.length > 0 && (
        <ul className="mt-4 max-w-[68ch] list-disc space-y-1 pl-6">
          {summary.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {many && canZip && (
          <button type="button" className="btn btn-main" onClick={() => onZip(`${base}-files.zip`, summaryText(delivered))}>
            Download all as a ZIP
          </button>
        )}
        <SaveSummary text={summaryText(delivered)} name={`${base}-summary.txt`} />
      </div>
      {many && !canZip && <p className="mt-3 text-quiet">These files are too big for one ZIP, so save them one at a time.</p>}
      <ul className="mt-4 max-h-72 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
        {files.map((file) => (
          <li key={file.name} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2">
            <a href={file.url} download={file.name} className="min-w-0 py-1 break-all font-mono">
              {file.name}
            </a>
            <span className="text-quiet">
              {plural(file.rows, "row")}, {formatBytes(file.blob.size)}
            </span>
          </li>
        ))}
      </ul>
      {next}
    </>
  );
}

function SaveSummary({ text, name }: { text: string; name: string }) {
  const save = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <button type="button" className="btn btn-plain" onClick={save}>
      Save this summary
    </button>
  );
}

function NextStep<Report extends { facts: FileFacts }, Options, Preview>({
  ui,
  loaded,
  delivered,
  run,
}: {
  ui: ToolUi<Report, Options, Preview>;
  loaded: Loaded<Report, Options, Preview>;
  delivered: Delivered;
  run: ReturnType<typeof useTool<Report, Options, Preview>>["run"];
}) {
  const router = useRouter();
  const next = ui.next(loaded.report);
  const go = async () => {
    let file: File = loaded.file;
    if (next.pass === "result") {
      // Checking a file is free at any size, so pass the whole result on, not the free part.
      const partial = delivered.summary.written < ui.outputRows(loaded.report, loaded.preview);
      const result = partial ? await run(loaded, Infinity) : delivered;
      if (!result) return;
      file = new File([result.files[0].blob], result.files[0].name);
    }
    handOff(next.to, file);
    router.push(toolPath(next.to));
  };
  return (
    <div className="mt-6 border-t border-rule pt-5">
      <h3 className="text-lg">Next step</h3>
      <p className="mt-1 mb-3 max-w-[60ch]">{next.text}</p>
      <button type="button" className="btn btn-plain" onClick={() => void go()}>
        {tools[next.to].short}
      </button>
    </div>
  );
}
