import type { ReadOptions, ReadPlan } from "../csv/read";
import type { Context, Encoding } from "../csv/source";
import type { SheetChoice } from "../xlsx/workbook";

/** How to read a file, plus the choices that change what a tool looks for. */
export interface AnalyzeOptions extends ReadOptions {
  /** Columns each row should have. */
  expected?: number;
  /** Columns the tool should look at, by position. */
  columns?: number[];
  trim?: boolean;
  ignoreCase?: boolean;
  /** Treats 00412 and 412 as the same ID. */
  ignoreZeros?: boolean;
  /** Columns that hold the same IDs in two files, by their position in each. */
  pairs?: [number, number][];
  /** Columns to leave out of a comparison, by position. */
  skip?: number[];
  /** With several files: how to read each one. */
  each?: ReadOptions[];
}

export interface FileFacts extends ReadPlan {
  bytes: number;
  rows: number;
  columns: string[];
  blankLines: number;
  mixedLineEndings: boolean;
  /** Set when the rows came from an Excel workbook. */
  sheet?: SheetChoice;
}

/** Facts about a file that isn't a CSV. */
export interface DocumentFacts {
  bytes: number;
  /** Shown beside the file name, such as "3 orders". Never file data. */
  about: string;
  /** Left out when the text encoding doesn't matter. */
  encoding?: Encoding;
  encodingGuessed?: boolean;
}

export interface OutputFile {
  name: string;
  blob: Blob;
  /** Null for files that aren't tables. */
  rows: number | null;
}

/** Shown with every download. The four counts always describe rows, never cells. */
export interface Summary {
  read: number;
  changed: number;
  removed: number;
  skipped: number;
  written: number;
  notes: string[];
  /** Shown instead of the counts above, for tools where those would mislead. */
  counts?: [label: string, rows: number][];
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
 * settings change; `run` writes the output. Tools for several files read them from `files`.
 */
export interface Tool<State, Report, Options, Preview> {
  analyze(blob: Blob, read: AnalyzeOptions, ctx: Context, files?: File[]): Promise<{ state: State; report: Report }>;
  preview(state: State, options: Options): Preview;
  run(blob: Blob, state: State, request: ExportRequest<Options>, ctx: Context, files?: File[]): Promise<ExportResult>;
}
