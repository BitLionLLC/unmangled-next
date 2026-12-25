import type { ToolId } from "@/config/tools";
import type { Peek } from "../csv/read";
import { CancelledError, UserError } from "../errors";
import { blocked } from "../tools/blocked";
import type { AnalyzeOptions, ExportResult, OutputFile, Summary } from "../tools/types";
import type { Request } from "../worker/protocol";
import { fitOptions, needColumn, reads, type Step, type StepRead } from "./steps";
import { warningsFor } from "./warnings";

/** Sends one request to the worker. */
export type Ask = <T>(request: Request, onProgress?: (fraction: number) => void) => Promise<T>;

export interface Job {
  file: File;
  /** The settings exactly as they are on screen, for the file they were made with. */
  exact?: { read: AnalyzeOptions; options: unknown };
}

export interface StepDone {
  tool: ToolId;
  report: unknown;
  summary: Summary;
  /** What worked out differently from the file the settings came from, and what to check in the result. */
  notes: string[];
}

export interface FileDone {
  file: File;
  steps: StepDone[];
  outputs: OutputFile[];
  /** The last CSV that was made, for a look at the rows. */
  look: Blob | null;
  /** Why this file was stopped. Nothing is made for it then. */
  problem: { tool: ToolId; message: string } | null;
}

/** Reads a file the way the step asks, with its columns looked up by name. */
async function open(ask: Ask, step: Step, file: File, notes: string[], onProgress: (fraction: number) => void) {
  const { encoding, columns, ...plain }: StepRead = step.read;
  const read: AnalyzeOptions = { ...plain };
  const analyze = (from = 0) => ask<{ facts: { encodingGuessed?: boolean } }>({ op: "analyze", tool: step.tool, files: [file], read, slot: "batch" }, (f) => onProgress(from + f * (1 - from)));
  if (reads[step.tool] !== "csv") {
    const report = await analyze();
    if (!encoding || !report.facts.encodingGuessed) return { read, report };
    read.encoding = encoding;
    return { read, report: await analyze(0.5) };
  }
  if (encoding || columns) {
    let start = await ask<Peek>({ op: "peek", blob: file, read, rows: 0 });
    if (encoding && start.encodingGuessed) {
      read.encoding = encoding;
      start = await ask<Peek>({ op: "peek", blob: file, read, rows: 0 });
    }
    if (columns) read.columns = [...new Set(columns.map((ref) => needColumn(start.columns, ref, notes)))];
  }
  return { read, report: await analyze() };
}

async function runFile(ask: Ask, job: Job, steps: Step[], onProgress: (fraction: number) => void): Promise<FileDone> {
  const done: FileDone = { file: job.file, steps: [], outputs: [], look: null, problem: null };
  let file = job.file;
  for (const [i, step] of steps.entries()) {
    const part = (from: number, to: number) => (f: number) => onProgress((i + from + (to - from) * f) / steps.length);
    try {
      const notes: string[] = [];
      let report: unknown;
      let options: unknown;
      if (i === 0 && job.exact) {
        report = await ask({ op: "analyze", tool: step.tool, files: [file], read: job.exact.read, slot: "batch" }, part(0, 0.6));
        options = job.exact.options;
      } else {
        report = (await open(ask, step, file, notes, part(0, 0.6))).report;
        const fitted = fitOptions(step, report, job.file.name);
        options = fitted.options;
        notes.push(...fitted.notes);
      }
      notes.push(...warningsFor(step.tool, report));
      const reason = blocked(step.tool, report, await ask({ op: "preview", tool: step.tool, options, slot: "batch" }));
      if (reason) throw new UserError(reason);
      const { files, summary } = await ask<ExportResult>({ op: "run", tool: step.tool, options, fileName: job.file.name, maxRows: Infinity, slot: "batch" }, part(0.6, 1));
      done.steps.push({ tool: step.tool, report, summary, notes });
      if (i === steps.length - 1) {
        done.outputs.push(...files);
        if (files.length && files[0].name.endsWith(".csv")) done.look = files[0].blob;
      } else {
        const passed = files[step.pass ?? 0];
        if (!passed) throw new UserError("This step didn’t make the file that the next step needs.");
        // Files the next step doesn't use, such as removed rows, are still part of the result.
        done.outputs.push(...files.filter((f) => f !== passed));
        if (passed.name.endsWith(".csv")) done.look = passed.blob;
        file = new File([passed.blob], job.file.name);
      }
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return { ...done, outputs: [], look: null, problem: { tool: step.tool, message: error.message } };
    }
  }
  return done;
}

/** Gives files with the same name a number, so none replaces another in a ZIP or a folder. */
export function uniqueNames(results: FileDone[]): FileDone[] {
  const used = new Set(["summary.txt"]);
  return results.map((result) => ({
    ...result,
    outputs: result.outputs.map((output) => {
      const [, base, ending] = /^(.*?)(\.[^.]*)?$/s.exec(output.name)!;
      let { name } = output;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${ending ?? ""}`;
      used.add(name.toLowerCase());
      return { ...output, name };
    }),
  }));
}

/** Runs the steps on each file in turn. A file that doesn't fit is reported, and the others go on. */
export async function runSteps(ask: Ask, jobs: Job[], steps: Step[], onProgress: (file: number, fraction: number) => void, stopped: () => boolean = () => false): Promise<FileDone[]> {
  const results: FileDone[] = [];
  try {
    for (const [i, job] of jobs.entries()) {
      if (stopped()) throw new CancelledError();
      onProgress(i, i / jobs.length);
      results.push(await runFile(ask, job, steps, (f) => onProgress(i, (i + f) / jobs.length)));
    }
  } finally {
    // Don't hold on to the last file.
    void ask({ op: "forget", slot: "batch" }).catch(() => {});
  }
  return uniqueNames(results);
}

