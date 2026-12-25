import { limits } from "@/config/site";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { LineEndings, planRead, readRecords } from "../csv/read";
import type { CsvRecord } from "../csv/reader";
import { csvRow, detach, escapeFormula, isFormulaLike, TextBlob, utf8Length } from "../csv/write";
import { conversionNotes, freeLimitNote } from "./shared";
import type { FileFacts, OutputFile, Tool } from "./types";

export interface SplitOptions {
  by: "rows" | "size";
  rowsPerFile: number;
  mbPerFile: number;
  /** Leave formula-like cells untouched. */
  exact: boolean;
  /** Start each file with a byte order mark so Excel reads accents correctly. */
  bom: boolean;
}

export interface SplitReport {
  facts: FileFacts;
  /** Rows whose column count differs from the header. */
  unevenRows: number;
  unclosedQuotes: number;
  firstUnclosedLine: number;
  formulaRows: number;
  sampleRows: string[][];
}

export interface SplitPart {
  firstRow: number;
  lastRow: number;
  rows: number;
  bytes: number;
}

export interface SplitPreview {
  /** At most the first 100 files. */
  parts: SplitPart[];
  totalFiles: number;
  formulaSamples: { row: number; before: string; after: string }[];
  oversizeRows: number;
  problem: string | null;
}

interface SplitState {
  facts: FileFacts;
  header: string;
  headerCells: string[];
  headerExact: string;
  eol: string;
  /** UTF-8 size of each row including its line ending. */
  sizes: Uint32Array;
  /** Size of rows that get longer when formulas are made safe. */
  safeSizes: Map<number, number>;
  formulaSamples: SplitPreview["formulaSamples"];
}

const safeRow = (cells: string[], delimiter: string) => csvRow(cells.map(escapeFormula), delimiter);

/** Row count of each output file. */
export function planParts(state: SplitState, options: SplitOptions) {
  const total = state.facts.rows;
  if (options.by === "rows") {
    const size = Math.max(1, Math.floor(options.rowsPerFile));
    return { counts: chunk(total, size), oversizeRows: 0 };
  }
  const limit = options.mbPerFile * 1_000_000;
  const overhead = headerSize(state, options);
  const counts: number[] = [];
  let bytes = overhead;
  let rows = 0;
  let oversizeRows = 0;
  for (let i = 0; i < total; i++) {
    const size = rowSize(state, i, options.exact);
    if (overhead + size > limit) oversizeRows++;
    if (rows > 0 && bytes + size > limit) {
      counts.push(rows);
      bytes = overhead;
      rows = 0;
    }
    bytes += size;
    rows++;
  }
  if (rows) counts.push(rows);
  return { counts, oversizeRows };
}

function chunk(total: number, size: number) {
  // A tiny size on a huge file would build an enormous list just to be refused.
  const files = Math.ceil(total / size);
  return Array.from({ length: Math.min(files, limits.splitFiles + 1) }, (_, i) =>
    Math.min(size, total - i * size),
  );
}

const rowSize = (state: SplitState, row: number, exact: boolean) =>
  exact ? state.sizes[row] : (state.safeSizes.get(row) ?? state.sizes[row]);

const headerSize = (state: SplitState, options: SplitOptions) =>
  utf8Length(options.exact ? state.headerExact : state.header) + state.eol.length + (options.bom ? 3 : 0);

function planProblem(files: number, options: SplitOptions): string | null {
  const value = options.by === "rows" ? options.rowsPerFile : options.mbPerFile;
  if (!(value > 0)) return "Enter a number greater than zero.";
  if (files > limits.splitFiles)
    return `That would make more than ${plural(limits.splitFiles, "file")}. Choose a larger size.`;
  return null;
}

export const split: Tool<SplitState, SplitReport, SplitOptions, SplitPreview> = {
  async analyze(blob, read, ctx) {
    const plan = await planRead(blob, read, ctx);
    const endings = new LineEndings();
    const safeSizes = new Map<number, number>();
    const formulaSamples: SplitState["formulaSamples"] = [];
    const sampleRows: string[][] = [];
    let sizes = new Uint32Array(1 << 14);
    let header: CsvRecord | null = null;
    let rows = 0;
    let blankLines = 0;
    let unevenRows = 0;
    let unclosedQuotes = 0;
    let firstUnclosedLine = 0;

    for await (const batch of readRecords(blob, plan, ctx)) {
      for (const record of batch) {
        endings.add(record.eol);
        // In a one-column file a blank line is an empty value, so it is kept.
        if (record.blank && header?.cells.length !== 1) {
          blankLines++;
          continue;
        }
        if (!header) {
          header = record;
          continue;
        }
        if (rows === sizes.length) {
          const bigger = new Uint32Array(sizes.length * 2);
          bigger.set(sizes);
          sizes = bigger;
        }
        // A final row without a line ending is given one, so files can be joined again.
        sizes[rows] = utf8Length(record.raw) + (record.eol || endings.main).length;
        if (record.cells.length !== header.cells.length) unevenRows++;
        if (record.flags & 2) {
          unclosedQuotes++;
          firstUnclosedLine ||= record.line;
        }
        if (record.cells.some(isFormulaLike)) {
          const safe = safeRow(record.cells, plan.delimiter);
          safeSizes.set(rows, utf8Length(safe) + (record.eol || endings.main).length);
          const cell = record.cells.find(isFormulaLike)!;
          if (formulaSamples.length < 5)
            formulaSamples.push({ row: rows + 1, before: detach(cell), after: detach(escapeFormula(cell)) });
        }
        if (sampleRows.length < 5) sampleRows.push(record.cells.map(detach));
        rows++;
      }
    }
    if (!header) throw new UserError("This file only contains blank lines. There are no rows to split.");
    if (!rows) throw new UserError("This file has a header but no rows below it, so there is nothing to split.");

    const facts: FileFacts = {
      ...plan,
      bytes: blob.size,
      rows,
      columns: header.cells.map(detach),
      blankLines,
      mixedLineEndings: endings.mixed,
    };
    const headerHasFormula = header.cells.some(isFormulaLike);
    return {
      state: {
        facts,
        headerCells: facts.columns,
        headerExact: detach(header.raw),
        header: headerHasFormula ? safeRow(header.cells, plan.delimiter) : detach(header.raw),
        eol: endings.main,
        sizes,
        safeSizes,
        formulaSamples,
      },
      report: {
        facts,
        unevenRows,
        unclosedQuotes,
        firstUnclosedLine,
        formulaRows: safeSizes.size + (headerHasFormula ? 1 : 0),
        sampleRows,
      },
    };
  },

  preview(state, options) {
    const invalid = planProblem(0, options);
    if (invalid) return { parts: [], totalFiles: 0, formulaSamples: state.formulaSamples, oversizeRows: 0, problem: invalid };
    const { counts, oversizeRows } = planParts(state, options);
    const parts: SplitPart[] = [];
    let row = 0;
    for (const rows of counts.slice(0, 100)) {
      let bytes = headerSize(state, options);
      for (let i = row; i < row + rows; i++) bytes += rowSize(state, i, options.exact);
      parts.push({ firstRow: row + 1, lastRow: row + rows, rows, bytes });
      row += rows;
    }
    return {
      parts,
      totalFiles: counts.length,
      formulaSamples: state.formulaSamples,
      oversizeRows,
      problem: planProblem(counts.length, options),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts } = state;
    const { counts } = planParts(state, options);
    const problem = planProblem(counts.length, options);
    if (problem) throw new UserError(problem);

    const target = Math.min(facts.rows, maxRows);
    const digits = String(counts.length).length;
    const files: OutputFile[] = [];
    const header = (options.exact ? state.headerExact : state.header) + state.eol;
    let changed = 0;
    let written = 0;
    let out: TextBlob | null = null;
    let sawHeader = false;

    const close = () => {
      if (!out) return;
      const number = String(files.length + 1).padStart(digits, "0");
      files.push({ name: `${baseName(fileName)}-part-${number}.csv`, blob: out.finish(), rows: out.rows });
      out = null;
    };

    reading: for await (const batch of readRecords(blob, facts, ctx)) {
      for (const record of batch) {
        if (record.blank && (!sawHeader || facts.columns.length !== 1)) continue;
        if (!sawHeader) {
          sawHeader = true;
          continue;
        }
        if (written >= target) break reading;
        if (!out) {
          out = new TextBlob(options.bom);
          out.write(header);
        }
        const rewrite = !options.exact && state.safeSizes.has(written);
        if (rewrite) changed++;
        out.write((rewrite ? safeRow(record.cells, facts.delimiter) : record.raw) + (record.eol || state.eol));
        out.rows++;
        written++;
        if (out.rows === counts[files.length]) close();
      }
    }
    close();

    const notes = conversionNotes(facts);
    if (changed) notes.push(`${plural(changed, "row")} had an apostrophe added so a spreadsheet won't run a cell as a formula.`);
    if (options.exact && state.safeSizes.size)
      notes.push("Exact copy: cells that look like formulas were left as they are.");
    if (written < facts.rows) notes.push(freeLimitNote(facts.rows - written));
    return {
      files,
      summary: { read: facts.rows, changed, removed: 0, skipped: facts.rows - written, written, notes },
    };
  },
};
