"use client";

import Link from "next/link";
import { useEffect } from "react";
import { site } from "@/config/site";
import { type ToolId, toolPath } from "@/config/tools";
import { baseName, formatCount } from "@/lib/format";
import { type Step, toStep } from "@/lib/recipes/steps";
import { clearWork } from "@/lib/work";
import { BuyButton } from "../license/BuyButton";
import { type Headline, RunBusy, RunResults } from "./RunResults";
import { SaveRecipe } from "./SaveRecipe";
import type { Loaded } from "./useTool";
import { useRun } from "./useRun";

/** Uses the settings on screen for the open file and all the others. */
export function Batch<Report, Options, Preview>({
  tool,
  loaded,
  extra,
  before,
  headline,
  rows,
  blocked,
  unlocked,
  openAlone,
  justThis,
}: {
  tool: ToolId;
  loaded: Loaded<Report, Options, Preview>;
  extra: File[];
  before: Step[];
  headline: Headline;
  /** Rows the open file would produce. */
  rows: number;
  blocked: string | null;
  unlocked: boolean;
  openAlone(file: File): void;
  /** Downloads the open file and leaves the others. */
  justThis(maxRows: number): void;
}) {
  const run = useRun();
  const { clear } = run;
  const { files, read, options, report } = loaded;
  // Results made with other settings or files would be misleading.
  useEffect(() => clear, [clear, files, read, options, extra]);
  const all = [files[0], ...extra];
  const count = formatCount(all.length);

  if (run.results)
    return (
      <>
        {run.busy && <div className="mb-5"><RunBusy busy={run.busy} names={all.map((f) => f.name)} onCancel={run.stop} /></div>}
        <RunResults run={run} results={run.results} name={`${baseName(files[0].name)}-and-${extra.length}-more`} headline={headline} openAlone={openAlone} />
        <SaveRecipe steps={[...before, toStep(tool, report, read, options)]} />
      </>
    );
  if (run.busy) return <RunBusy busy={run.busy} names={all.map((f) => f.name)} onCancel={run.stop} />;

  const start = async () => {
    const jobs = all.map((file, i) => (i ? { file } : { file, exact: { read, options } }));
    if (await run.start(jobs, [toStep(tool, report, read, options)])) void clearWork();
  };
  const error = run.error && <p role="alert" className="mt-3 text-was">{run.error}</p>;
  if (blocked)
    return (
      <>
        <h2 className="mb-2 text-xl">Download</h2>
        <p className="text-was" role="alert">{blocked}</p>
      </>
    );
  if (unlocked)
    return (
      <>
        <h2 className="mb-3 text-xl">Download</h2>
        <button type="button" className="btn btn-main" onClick={() => void start()}>
          Fix all {count} files
        </button>
        <p className="mt-3 max-w-[60ch] text-quiet">
          Each file is checked on its own. If the settings don’t fit one, it’s left alone and you see why. Your originals stay as they are.
        </p>
        {error}
      </>
    );
  return (
    <>
      <h2 className="mb-2 text-xl">
        Fix all {count} files for ${site.pass.priceUsd}
      </h2>
      <p className="mb-4 max-w-[60ch]">
        One payment gives you {site.pass.hours} hours of downloads with no row limit, and any number of batches of files, in every tool. It
        doesn’t renew. Your work is kept in this browser while you pay, and deleted after you download it or after {site.pass.hours} hours.
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <BuyButton plan="pass" from={toolPath(tool)} work={{ tool, files, read, options, extra, before }}>
          Pay ${site.pass.priceUsd} and fix {count} files
        </BuyButton>
        <button type="button" className="btn btn-plain" onClick={() => justThis(rows <= site.freeRows ? Infinity : site.freeRows)}>
          {rows <= site.freeRows ? "Download only the open file, free" : `Download the first ${formatCount(site.freeRows)} rows of the open file free`}
        </button>
      </div>
      <p className="mt-4 text-quiet">
        Need this every month, or already have a license key? <Link href="/pricing">See Pro and enter a key</Link>.
      </p>
    </>
  );
}
