import { UserError } from "../errors";
import { plural } from "../format";
import { LineEndings, planRead, readRecords, type ReadOptions, type ReadPlan } from "../csv/read";
import type { CsvRecord } from "../csv/reader";
import type { Context } from "../csv/source";
import { csvRow, detach, escapeFormula, isFormulaLike } from "../csv/write";
import type { FileFacts } from "./types";

export const encodingNames = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16",
  "utf-16be": "UTF-16 (big endian)",
  "windows-1252": "Windows-1252 (Western Europe)",
  "windows-1250": "Windows-1250 (Central Europe)",
  "windows-1251": "Windows-1251 (Cyrillic)",
  "windows-1253": "Windows-1253 (Greek)",
  "windows-1254": "Windows-1254 (Turkish)",
  macintosh: "Mac Roman (old Mac files)",
  shift_jis: "Shift JIS (Japanese)",
  gb18030: "GB 18030 (Simplified Chinese)",
  big5: "Big5 (Traditional Chinese)",
  "euc-kr": "EUC-KR (Korean)",
} as const;

/** Notes about reading and rewriting that apply whichever tool is used. */
export function conversionNotes(facts: FileFacts): string[] {
  const notes: string[] = [];
  if (facts.encoding !== "utf-8")
    notes.push(`Text was converted from ${encodingNames[facts.encoding]} to UTF-8.`);
  if (facts.blankLines) notes.push(`${plural(facts.blankLines, "blank line")} left out.`);
  return notes;
}

export const freeLimitNote = (left: number) =>
  `${plural(left, "row")} not included because the free download stops at a set number of rows.`;

export const formulaNotes = (formulas: number, exact: boolean): string[] => [
  ...(formulas ? [`${plural(formulas, "row")} had an apostrophe added so a spreadsheet won't run a cell as a formula.`] : []),
  ...(exact ? ["Exact copy: cells that look like formulas were left as they are."] : []),
];

/** Writes cells, or the row exactly as it was when nothing in it changed. */
export function rowWriter(delimiter: string, exact: boolean) {
  const writer = {
    /** Rows that had a formula made safe. */
    formulas: 0,
    row(cells: string[], raw?: string): string {
      if (exact || !cells.some(isFormulaLike)) return raw ?? csvRow(cells, delimiter);
      writer.formulas++;
      return csvRow(cells.map(escapeFormula), delimiter);
    },
  };
  return writer;
}

/** Reports one part of a job, so several passes over a file share one progress bar. */
export const phase = (ctx: Context, from: number, to: number): Context => ({
  shared: ctx.shared,
  isCancelled: ctx.isCancelled,
  progress: (done, total) => ctx.progress(from + (to - from) * (total ? done / total : 1), 1),
});

/** Reads a whole file once and collects the facts every tool reports. */
export async function scan(
  blob: Blob,
  read: ReadOptions,
  ctx: Context,
  visit: (record: CsvRecord, row: number) => void,
  begin: (header: string[], plan: ReadPlan) => void | Promise<void> = () => {},
): Promise<{ facts: FileFacts; eol: "\n" | "\r\n" | "\r" }> {
  const plan = await planRead(blob, read, ctx);
  const endings = new LineEndings();
  let header: string[] | null = null;
  let rows = 0;
  let blankLines = 0;
  for await (const batch of readRecords(blob, plan, ctx))
    for (const record of batch) {
      endings.add(record.eol);
      // In a one-column file a blank line is an empty value, so it is kept.
      if (record.blank && header?.length !== 1) {
        blankLines++;
      } else if (!header) {
        header = record.cells.map(detach);
        await begin(header, plan);
      } else visit(record, rows++);
    }
  if (!header) throw new UserError("This file only contains blank lines. There are no rows to check.");
  if (!rows) throw new UserError("This file has a header but no rows below it, so there is nothing to check.");
  return {
    facts: { ...plan, bytes: blob.size, rows, columns: header, blankLines, mixedLineEndings: endings.mixed },
    eol: endings.main,
  };
}

/** Reads the rows again. Stops early when `visit` returns false. */
export async function eachRow(
  blob: Blob,
  facts: FileFacts,
  ctx: Context,
  visit: (record: CsvRecord, row: number) => boolean | void,
) {
  let row = -1;
  for await (const batch of readRecords(blob, facts, ctx))
    for (const record of batch) {
      if (record.blank && (row < 0 || facts.columns.length !== 1)) continue;
      if (row >= 0 && visit(record, row) === false) return;
      row++;
    }
}

export const columnName = (columns: string[], index: number) => columns[index]?.trim() || `Column ${index + 1}`;

/** Says which file a problem is in, for tools that read several. */
export async function inFile<T>(index: number, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof UserError) throw new UserError(`File ${index + 1}: ${error.message}`);
    throw error;
  }
}

/** A heading reduced to its letters and digits, so "E-mail" and "email" match. */
export const looseName = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
