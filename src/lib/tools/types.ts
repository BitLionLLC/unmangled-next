import type { ReadOptions, ReadPlan } from "../csv/read";
import type { Context } from "../csv/source";

export interface FileFacts extends ReadPlan {
  bytes: number;
  rows: number;
  columns: string[];
  blankLines: number;
  mixedLineEndings: boolean;
}

export interface OutputFile {
  name: string;
  blob: Blob;
  rows: number;
}

/** Shown with every download. The four counts always describe rows, never cells. */
export interface Summary {
  read: number;
  changed: number;
  removed: number;
  skipped: number;
  written: number;
  notes: string[];
}

export interface ExportResult {
  files: OutputFile[];
  summary: Summary;
}

export interface ExportRequest<Options> {
  options: Options;
  fileName: string;
  /** Stop after this many output rows. Infinity for a paid download. */
  maxRows: number;
}

/**
 * One tool. `analyze` reads the whole file once; `preview` is instant and runs on every
 * settings change; `run` writes the output.
 */
export interface Tool<State, Report, Options, Preview> {
  analyze(blob: Blob, read: ReadOptions, ctx: Context): Promise<{ state: State; report: Report }>;
  preview(state: State, options: Options): Preview;
  run(blob: Blob, state: State, request: ExportRequest<Options>, ctx: Context): Promise<ExportResult>;
}
