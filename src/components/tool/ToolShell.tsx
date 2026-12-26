"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { limits, site } from "@/config/site";
import { type ToolId, toolList, toolPath, tools } from "@/config/tools";
import { baseName, formatBytes, formatCount, plural } from "@/lib/format";
import { handOff } from "@/lib/handoff";
import { blocked } from "@/lib/tools/blocked";
import type { DocumentFacts, FileFacts } from "@/lib/tools/types";
import type { AnalyzeOptions } from "@/lib/worker/protocol";
import type { ReadOptions } from "@/lib/csv/read";
import { makes, opensWorkbooks, reads, repeatable, type Step, toStep } from "@/lib/recipes/steps";
import { useLicense } from "@/lib/license";
import type { SavedWork } from "@/lib/work";
import { BuyButton } from "../license/BuyButton";
import { when } from "../license/LicensePanel";
import { Batch } from "./Batch";
import { countsOf, FileLinks, fileLine, SaveSummary, summaryLines } from "./downloads";
import { AddFile, DropZone, type Input, type Several } from "./DropZone";
import { EncodingChoice, ReadSettings, SheetPicker } from "./ReadSettings";
import { SaveRecipe } from "./SaveRecipe";
import { ToolChoices } from "./ToolChoices";
import { type Delivered, type Loaded, useTool } from "./useTool";

export interface Finding {
  tone: "problem" | "care" | "ok";
  text: ReactNode;
}

/** What every report holds. Tools for several files add the facts of each one. */
export interface Reported {
  facts: FileFacts | DocumentFacts;
  each?: FileFacts[];
}

export interface ToolUi<Report extends Reported, Options, Preview> {
  id: ToolId;
  sample(): File | File[];
  /** Set by tools that work on more than one file. */
  several?: Several;
  /** Set by tools that read something other than a CSV. */
  reads?: Input;
  /** `previous` holds the choices made before the same file was read another way. */
  initialOptions(report: Report, previous?: Options): Options;
  /** The one-sentence diagnosis. */
  headline(report: Report): string;
  findings(report: Report): Finding[];
  settingsTitle?: string;
  Settings(props: SettingsProps<Report, Options, Preview>): ReactNode;
  Preview(props: { report: Report; options: Options; preview: Preview; setOptions(options: Options): void; names: string[] }): ReactNode;
  /** Rows the full download would contain. */
  outputRows(report: Report, preview: Preview): number;
  /** Fits "Download all 48,201 ___". */
  rowsNoun: string;
  /** The button for tools that don't make rows, such as "Download the PDF". */
  downloadLabel?(report: Report): string;
  /** The single most useful next tool, if there is one. */
  next(report: Report): Next<Options> | null;
}

export interface Next<Options> {
  to: ToolId;
  text: string;
  /** "original" passes the visitor's own file along. */
  pass: "result" | "original";
  /** Makes the result in a form the next tool can read. */
  as?(options: Options): Options;
  /** Which of the files made that way to pass on. The first, unless set. */
  file?: number;
}

export interface SettingsProps<Report, Options, Preview> {
  report: Report;
  options: Options;
  preview: Preview;
  /** File names, in order. */
  names: string[];
  /** How the files are being read, including a change that is still running. */
  read: AnalyzeOptions;
  setOptions(options: Options): void;
  reread(read: AnalyzeOptions): void;
}

const toneStyle = {
  problem: "border-was bg-was-bg text-was",
  care: "border-care bg-care-bg text-care",
  ok: "border-now bg-now-bg text-now",
};
const toneLabel = { problem: "Problem", care: "Check", ok: "Good" };

export function ToolShell<Report extends Reported, Options, Preview>({
  ui,
}: {
  ui: ToolUi<Report, Options, Preview>;
}) {
  const tool = useTool<Report, Options, Preview>(ui.id, ui.initialOptions, ui.several?.least);
  const { loaded, busy, error, delivered, restored, extra } = tool;
  const license = useLicense();
  const heading = useRef<HTMLHeadingElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const files = loaded?.files;
  const names = files?.map((f) => f.name) ?? [];
  const reread = (read: AnalyzeOptions) => loaded && void tool.load(loaded.files, { ...loaded.read, ...read }, { previous: loaded.options });

  // Move keyboard and screen reader users to what just appeared.
  useEffect(() => heading.current?.focus(), [files]);
  useEffect(() => done.current?.focus(), [delivered]);

  return (
    <div className="rounded-lg border border-edge bg-sheet" data-testid="tool">
      <p className="sr-only" role="status">
        {busy ? busyText[busy.what] : delivered ? "Your download is ready." : loaded ? "Finished checking." : ""}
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
      {!loaded && !busy && (
        <DropZone
          onFiles={(added) => !ui.several ? void tool.load(added.slice(0, 1), {}, { extra: added.slice(1) }) : void tool.load(tool.passedOn && ui.several.byAge ? [...added, ...tool.pending] : [...tool.pending, ...added])}
          onError={tool.setError}
          sample={() => [ui.sample()].flat()}
          unlocked={license?.active ?? false}
          several={ui.several}
          pending={tool.pending}
          newest={tool.passedOn && (ui.several?.byAge ?? false)}
          onPending={(files) => void tool.load(files)}
          reads={ui.reads}
          workbooks={opensWorkbooks(ui.id)}
          free={tools[ui.id].free}
        />
      )}
      {loaded && (
        <>
          <FileBar loaded={loaded} several={ui.several} onReset={tool.reset} onReread={reread} reads={ui.reads} workbooks={opensWorkbooks(ui.id)} extra={extra} onExtra={tool.setExtra} onFiles={(files, read) => void tool.load(files, read, { extra, why: tool.why })} onError={tool.setError} />
          {restored && (
            <p className="border-b border-rule bg-now-bg px-5 py-3 text-now sm:px-6">Your {names.length + extra.length > 1 ? "files" : "file"} and settings are back as you left them.</p>
          )}
          {tool.why && (
            <div className="border-b border-rule bg-now-bg px-5 py-3 text-now sm:px-6">
              <p>We opened this tool because {tool.why}.</p>
              <details>
                <summary className="w-fit py-1 font-semibold">Use another tool for this file</summary>
                <ToolChoices
                  files={[...loaded.files, ...extra]}
                  tools={toolList.filter((t) => t.id !== ui.id && reads[t.id] === reads[ui.id]).map((t) => t.id)}
                />
              </details>
            </div>
          )}
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none sm:text-3xl" data-testid="diagnosis">
              {ui.headline(loaded.report)}
            </h2>
            <ul className="mt-4 space-y-2">
              {[...ui.findings(loaded.report), ...(loaded.report.each ?? [loaded.report.facts]).flatMap((facts, i, all) => readingFindings(facts, all.length > 1 ? names[i] : null))].map((finding, i) => (
                <li key={i} className={`border-l-4 px-3 py-2 ${toneStyle[finding.tone]}`}>
                  <strong>{toneLabel[finding.tone]}:</strong> {finding.text}
                </li>
              ))}
            </ul>
          </section>
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 className="mb-4 text-xl">{ui.settingsTitle ?? "Adjust the fix"}</h2>
            <ui.Settings
              report={loaded.report}
              options={loaded.options}
              preview={loaded.preview}
              names={names}
              read={loaded.read}
              setOptions={(options) => void tool.setOptions(options)}
              reread={reread}
            />
          </section>
          <section className="border-b border-rule p-5 sm:p-6">
            <h2 className="mb-4 text-xl">Preview</h2>
            <ui.Preview report={loaded.report} options={loaded.options} preview={loaded.preview} setOptions={(options) => void tool.setOptions(options)} names={names} />
          </section>
          <section className="p-5 sm:p-6">
            {extra.length > 0 ? (
              <Batch
                tool={ui.id}
                loaded={loaded}
                extra={extra}
                before={tool.before}
                headline={(_, report) => ui.headline(report as Report)}
                rows={ui.outputRows(loaded.report, loaded.preview)}
                blocked={blocked(ui.id, loaded.report, loaded.preview)}
                unlocked={license?.active || (tools[ui.id].free ?? false)}
                openAlone={(file) => void tool.load([file])}
                justThis={(max) => {
                  tool.setExtra([]);
                  void tool.deliver(max);
                }}
              />
            ) : delivered ? (
              <Done
                ref={done}
                delivered={delivered}
                base={baseName(names[0])}
                onZip={(name, summary) => void tool.zip(name, summary)}
                next={<NextStep ui={ui} loaded={loaded} delivered={delivered} before={tool.before} run={tool.run} />}
              />
            ) : (
              <DownloadPanel
                rows={ui.outputRows(loaded.report, loaded.preview)}
                noun={ui.rowsNoun}
                label={ui.downloadLabel?.(loaded.report)}
                blocked={blocked(ui.id, loaded.report, loaded.preview)}
                disabled={busy !== null}
                unlocked={license?.active ? (license.plan === "pass" ? `Your pass is active until ${when(license.expiresAt)}.` : "Pro is active.") : null}
                work={{ tool: ui.id, files: loaded.files, read: loaded.read, options: loaded.options, before: tool.before }}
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

function readingFindings(facts: FileFacts | DocumentFacts, name: string | null): Finding[] {
  const findings: Finding[] = [];
  if (facts.encodingGuessed)
    findings.push({
      tone: "care",
      text: `${name ?? "This file"} doesn’t say how its text is encoded. Check that accented letters look right below. If they don’t, change “Read as” above.`,
    });
  if ("blankLines" in facts && facts.blankLines)
    findings.push({ tone: "care", text: `${plural(facts.blankLines, "blank line")}${name ? ` in ${name}` : ""} will be left out of the download.` });
  return findings;
}

function FileBar<R extends Reported, O, P>({
  loaded,
  several,
  reads,
  workbooks,
  extra,
  onExtra,
  onReset,
  onReread,
  onFiles,
  onError,
}: {
  loaded: Loaded<R, O, P>;
  several?: Several;
  reads?: Input;
  workbooks: boolean;
  /** More files that get the same settings. */
  extra: File[];
  onExtra(files: File[]): void;
  onReset(): void;
  onReread(read: AnalyzeOptions): void;
  onFiles(files: File[], read: AnalyzeOptions): void;
  onError(message: string): void;
}) {
  const { files, report, read } = loaded;
  const each = report.each ?? [report.facts];
  const matching = { trim: read.trim, ignoreCase: read.ignoreCase, ignoreZeros: read.ignoreZeros };
  /** Positions of columns mean nothing once the files change, but how to read each file still holds. */
  const arrange = (order: number[], added: File[] = []) =>
    onFiles([...order.map((i) => files[i]), ...added], { ...matching, each: order.map((i) => read.each?.[i] ?? {}) });
  const readOne = (i: number, one: ReadOptions) =>
    several ? onReread({ each: files.map((_, j) => (j === i ? one : (read.each?.[j] ?? {}))), columns: undefined, skip: undefined, pairs: undefined }) : onReread(one);
  const order = [...files.keys()];
  /** Another sheet has other columns, so choices about columns start over. */
  const pickSheet = (i: number, sheet: string) =>
    onFiles(files, { ...matching, ...(several ? { each: files.map((_, j) => (j === i ? { sheet } : (read.each?.[j] ?? {}))) } : { sheet }) });
  return (
    <div className="border-b border-rule px-5 py-4 sm:px-6">
      <ul className="space-y-3">
        {files.map((file, i) => (
          <li key={i}>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
              <p className="min-w-0 break-words">
                {several?.roles && <span>{several.roles[i]}: </span>}
                <strong className="font-mono">{file.name}</strong>{" "}
                <span className="text-quiet">
                  {formatBytes(file.size)}, {describeFacts(each[i])}
                </span>
              </p>
              {!several && (
                <button type="button" className="btn-link" onClick={onReset}>
                  Use a different file
                </button>
              )}
              {several && !several.roles && (
                <span className="flex gap-4">
                  {i > 0 && (
                    <button type="button" className="btn-link" aria-label={`Move up ${file.name}`} onClick={() => arrange(order.toSpliced(i - 1, 2, i, i - 1))}>
                      Move up
                    </button>
                  )}
                  <button type="button" className="btn-link" aria-label={`Remove ${file.name}`} onClick={() => arrange(order.filter((j) => j !== i))}>
                    Remove
                  </button>
                </span>
              )}
            </div>
            <HowRead facts={each[i]} read={several ? (read.each?.[i] ?? {}) : read} onChange={(one) => readOne(i, one)} onSheet={(sheet) => pickSheet(i, sheet)} />
          </li>
        ))}
      </ul>
      {several && <p className="mt-2 flex flex-wrap gap-x-6">
        {files.length < several.most && <AddFile several={several} have={files.length} workbooks={workbooks} onFiles={(added) => arrange(order, added)} onError={onError}>Add another file</AddFile>}
        {several.roles && (
          <button type="button" className="btn-link" onClick={() => arrange([1, 0])}>
            {several.swap}
          </button>
        )}
        <button type="button" className="btn-link" onClick={onReset}>
          Start over
        </button>
      </p>}
      {!several && (
        <div className="mt-3">
          {extra.length > 0 && (
            <details>
              <summary className="w-fit py-1 font-semibold">{`${plural(extra.length, "more file")} will get the same settings`}</summary>
              <ul className="my-2 max-h-60 divide-y divide-rule overflow-y-auto rounded-md border border-rule" aria-label="More files">
                {extra.map((file, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
                    <span className="min-w-0 font-mono break-all">{file.name}</span>
                    <button type="button" className="btn-link" aria-label={`Remove ${file.name}`} onClick={() => onExtra(extra.filter((_, j) => j !== i))}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <AddFile have={1 + extra.length} reads={reads} workbooks={workbooks} onFiles={(added) => onExtra([...extra, ...added])} onError={onError}>
            {extra.length ? "Add more files" : "Fix more files with the same settings"}
          </AddFile>
        </div>
      )}
    </div>
  );
}

const describeFacts = (facts: FileFacts | DocumentFacts) =>
  "about" in facts ? facts.about : `${plural(facts.rows, "row")}, ${plural(facts.columns.length, "column")}`;

function HowRead({ facts, read, onChange, onSheet }: { facts: FileFacts | DocumentFacts; read: ReadOptions; onChange(read: ReadOptions): void; onSheet(sheet: string): void }) {
  if ("sheet" in facts && facts.sheet) return <SheetPicker {...facts.sheet} onChange={onSheet} />;
  if (!("about" in facts)) return <ReadSettings facts={facts} read={read} onChange={onChange} />;
  return facts.encoding ? <EncodingChoice encoding={facts.encoding} onChange={(encoding) => onChange({ encoding })} /> : null;
}

function DownloadPanel({
  rows,
  noun,
  label,
  blocked,
  disabled,
  unlocked,
  work,
  onDownload,
}: {
  rows: number;
  noun: string;
  /** Set by tools that don't make rows, which are always free. */
  label?: string;
  blocked: string | null;
  disabled: boolean;
  /** Says what the license allows, or null without one. */
  unlocked: string | null;
  work: SavedWork;
  onDownload(maxRows: number): void;
}) {
  const all = label ?? `Download all ${formatCount(rows)} ${noun}`;
  if (blocked)
    return (
      <>
        <h2 className="mb-2 text-xl">Download</h2>
        <p className="text-was" role="alert">{blocked}</p>
      </>
    );
  if (label || rows <= site.freeRows || unlocked)
    return (
      <>
        <h2 className="mb-3 text-xl">Download</h2>
        <button type="button" className="btn btn-main" disabled={disabled} onClick={() => onDownload(Infinity)}>
          {all}
        </button>
        <p className="mt-3 text-quiet">
          {!label && rows > site.freeRows && unlocked} {work.files.length > 1 ? "Your original files stay as they are." : "You get a new file. Your original stays as it is."}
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
    ...summaryLines(summary),
    "",
    ...files.map(fileLine),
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
  const counts = countsOf(summary);
  return (
    <>
      <h2 ref={ref} tabIndex={-1} className="text-xl outline-none">
        {many ? `Your ${formatCount(files.length)} files are ready` : "Your file has been downloaded"}
      </h2>
      <dl className={`mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule ${summary.counts ? "sm:grid-cols-3" : "sm:grid-cols-5"}`} data-testid="summary">
        {counts.map(([label, value]) => (
          <div key={label} className="bg-sheet px-4 py-3">
            <dt className="text-quiet">{label}</dt>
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
      <FileLinks files={files} />
      {next}
    </>
  );
}

function NextStep<Report extends Reported, Options, Preview>({
  ui,
  loaded,
  delivered,
  before,
  run,
}: {
  ui: ToolUi<Report, Options, Preview>;
  loaded: Loaded<Report, Options, Preview>;
  delivered: Delivered;
  before: Step[];
  run: ReturnType<typeof useTool<Report, Options, Preview>>["run"];
}) {
  const router = useRouter();
  const [other, setOther] = useState<ToolId | "">("");
  const id = useId();
  const next = ui.next(loaded.report);
  const made = makes[ui.id];
  // The suggestion knows how to turn this tool's result into something others can read.
  const convert = next?.pass === "result" ? { as: next.as, file: next.file } : {};
  const others = made ? toolList.filter((t) => reads[t.id] === made && t.id !== ui.id && !(next?.to === t.id && next.pass === "result")) : [];
  const stepWith = (options: Options, file?: number) => toStep(ui.id, loaded.report, loaded.read, options, file);

  const go = async (step: Next<Options>) => {
    let file: File = loaded.files[0];
    let steps = before;
    if (step.pass === "result") {
      // Checking a file is free at any size, so pass the whole result on, not the free part.
      const partial = delivered.summary.written < ui.outputRows(loaded.report, loaded.preview);
      const options = step.as?.(loaded.options) ?? loaded.options;
      const result = step.as ? await run({ ...loaded, options }, Infinity) : partial ? await run(loaded, Infinity) : delivered;
      if (!result) return;
      const output = result.files[step.file ?? 0];
      file = new File([output.blob], output.name);
      // A recipe can go on only from tools whose result is one file made from one file.
      steps = made && repeatable(ui.id) ? [...before, stepWith(options, step.file)] : [];
    }
    handOff(step.to, [file], { made: true, steps });
    router.push(toolPath(step.to));
  };
  return (
    <>
      {next && (
        <div className="mt-6 border-t border-rule pt-5">
          <h3 className="text-lg">Next step</h3>
          <p className="mt-1 mb-3 max-w-[60ch]">{next.text}</p>
          <button type="button" className="btn btn-plain" onClick={() => void go(next)}>
            {tools[next.to].short}
          </button>
          {others.length > 0 && (
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label htmlFor={id} className="w-full font-semibold">Or use the result in another tool</label>
              <select id={id} className="field max-w-full" value={other} onChange={(e) => setOther(e.target.value as ToolId)}>
                <option value="">Choose a tool</option>
                {others.map((t) => <option key={t.id} value={t.id}>{t.short}</option>)}
              </select>
              <button type="button" className="btn btn-plain" disabled={!other} onClick={() => other && void go({ to: other, text: "", pass: "result", ...convert })}>
                Continue
              </button>
            </div>
          )}
        </div>
      )}
      {repeatable(ui.id) && <SaveRecipe steps={[...before, stepWith(loaded.options)]} />}
    </>
  );
}
