import { UserError } from "../errors";
import { type CsvRecord, CsvReader, type LineEnd } from "./reader";
import { type Context, detectEncoding, type Encoding, readText } from "./source";

export const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

/** What the visitor can override. Anything left out is detected. */
export interface ReadOptions {
  encoding?: Encoding;
  delimiter?: Delimiter;
}

export interface ReadPlan {
  encoding: Encoding;
  encodingGuessed: boolean;
  hasBom: boolean;
  delimiter: Delimiter;
}

export async function planRead(blob: Blob, options: ReadOptions, ctx: Context): Promise<ReadPlan> {
  if (blob.size === 0) throw new UserError("This file is empty. There are no rows to work with.");
  const detected = await detectEncoding(blob, ctx);
  const encoding = options.encoding ?? detected.encoding;
  return {
    encoding,
    encodingGuessed: detected.guessed && !options.encoding,
    hasBom: detected.hasBom,
    delimiter: options.delimiter ?? detectDelimiter(await readStart(blob, encoding)),
  };
}

/** The first part of the file as text. */
async function readStart(blob: Blob, encoding: Encoding) {
  const bytes = await blob.slice(0, 200_000).arrayBuffer();
  return new TextDecoder(encoding).decode(bytes, { stream: true });
}

export function sampleRecords(text: string, delimiter: string, complete: boolean): CsvRecord[] {
  const reader = new CsvReader(delimiter);
  reader.push(text);
  reader.end();
  const records: CsvRecord[] = [];
  for (let record = reader.next(); record; record = reader.next()) {
    if (record.blank) continue;
    if (records.length === 0) reader.expected = record.cells.length;
    records.push(record);
  }
  if (!complete && records.length > 1) records.pop();
  return records;
}

export async function readSample(blob: Blob, plan: ReadPlan) {
  return sampleRecords(await readStart(blob, plan.encoding), plan.delimiter, blob.size <= 200_000);
}

export interface Peek {
  encodingGuessed: boolean;
  columns: string[];
  rows: string[][];
}

/** The headings and first rows, without reading the whole file. */
export async function peek(blob: Blob, read: ReadOptions, ctx: Context, rows: number): Promise<Peek> {
  const plan = await planRead(blob, read, ctx);
  const [header, ...rest] = await readSample(blob, plan);
  return { encodingGuessed: plan.encodingGuessed, columns: header?.cells ?? [], rows: rest.slice(0, rows).map((r) => r.cells) };
}

/** Picks the separator that gives the most rows the same number of columns, above one. */
export function detectDelimiter(text: string): Delimiter {
  let best: Delimiter = ",";
  let bestScore = 0;
  for (const delimiter of DELIMITERS) {
    const counts = new Map<number, number>();
    const records = sampleRecords(text, delimiter, text.length < 200_000);
    for (const { cells } of records) counts.set(cells.length, (counts.get(cells.length) ?? 0) + 1);
    const [columns, rows] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [1, 0];
    if (columns < 2) continue;
    // The header counts for a lot: titles rarely contain a stray separator.
    const headerAgrees = records[0].cells.length === columns ? 1 : 0.6;
    const score = (rows / records.length) * headerAgrees + Math.min(columns, 50) / 500;
    if (score > bestScore) [best, bestScore] = [delimiter, score];
  }
  return best;
}

/** Streams records in batches, one batch per megabyte read. */
export async function* readRecords(
  blob: Blob,
  plan: ReadPlan,
  ctx: Context,
  expected?: number,
): AsyncGenerator<CsvRecord[]> {
  const reader = new CsvReader(plan.delimiter);
  reader.expected = expected ?? 0;
  const drain = () => {
    const batch: CsvRecord[] = [];
    for (let record = reader.next(); record; record = reader.next()) {
      if (!reader.expected && !record.blank) reader.expected = record.cells.length;
      batch.push(record);
    }
    return batch;
  };
  for await (const text of readText(blob, plan.encoding, ctx)) {
    reader.push(text);
    yield drain();
  }
  reader.end();
  yield drain();
}

export class LineEndings {
  private counts: Record<string, number> = { "\n": 0, "\r\n": 0, "\r": 0 };
  add(eol: LineEnd) {
    if (eol) this.counts[eol]++;
  }
  get mixed() {
    return Object.values(this.counts).filter(Boolean).length > 1;
  }
  get main(): Exclude<LineEnd, ""> {
    const [eol, count] = Object.entries(this.counts).sort((a, b) => b[1] - a[1])[0];
    return (count ? eol : "\n") as Exclude<LineEnd, "">;
  }
}
