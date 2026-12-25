import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { columnKinds, type Kind, kindOf } from "../csv/kinds";
import { DELIMITERS, LineEndings, planRead, readRecords, readSample } from "../csv/read";
import { type CsvRecord, parseLine, STRAY_QUOTE, UNCLOSED_QUOTE } from "../csv/reader";
import { csvCell, csvRow, detach, escapeFormula, isFormulaLike, TextBlob } from "../csv/write";
import { conversionNotes, freeLimitNote } from "./shared";
import type { FileFacts, OutputFile, Tool } from "./types";

export type IssueKind = "extra" | "short" | "broken" | "unclosed" | "stray" | "separator" | "trailing";
export const issueKinds: IssueKind[] = ["extra", "short", "broken", "unclosed", "stray", "separator", "trailing"];

export interface ColumnsOptions {
  extra: "aside" | "merge" | "keep";
  /** Column that swallows the extra pieces when `extra` is "merge". */
  mergeColumn: number;
  short: "pad" | "aside" | "keep";
  /** What to put where a broken line is rejoined. */
  join: "\n" | " ";
  /** Line breaks inside quoted cells are valid, but some importers reject them. */
  cellBreaks: "keep" | "space";
  exact: boolean;
}

export interface ColumnsReport {
  facts: FileFacts;
  expected: number;
  headerColumns: number;
  /** Column counts found, most common first. */
  widths: { columns: number; rows: number }[];
  counts: Record<IssueKind, number>;
  problemRows: number;
  cellBreakRows: number;
  formulaRows: number;
  /** Column that best explains the extra pieces, when the data makes it clear. */
  suggestedMerge: number | null;
}

export interface FixedRow {
  line: number;
  kind: IssueKind;
  raw: string;
  /** null when the row goes to the separate review file. */
  cells: string[] | null;
  highlighted: number[];
}

export interface ColumnsPreview {
  samples: Record<IssueKind, FixedRow[]>;
  toReview: number;
  stillUneven: number;
}

/** A row after the reader and the line-joining step, before any choice is applied. */
interface Row {
  line: number;
  raw: string;
  eol: string;
  cells: string[];
  /** For a rejoined row: the pieces, one per original line. */
  pieces: string[][] | null;
  kind: IssueKind | null;
}

interface ColumnsState {
  facts: FileFacts;
  expected: number;
  kinds: (Kind | null)[];
  eol: "\n" | "\r\n" | "\r";
  counts: Record<IssueKind, number>;
  samples: Record<IssueKind, Row[]>;
}

const SAMPLES = 50;

/**
 * Names the problem with each record. Holds back short rows until it knows whether the
 * next lines are the rest of them.
 */
class Classifier {
  private pending: CsvRecord[] = [];
  private pendingWidth = 0;

  constructor(
    private delimiter: string,
    private expected: number,
    private kinds: (Kind | null)[],
  ) {}

  push(record: CsvRecord): Row[] {
    const out: Row[] = [];
    if (this.pending.length) {
      const width = this.pendingWidth + record.cells.length - 1;
      if (this.isRestOfRow(record) && width <= this.expected) {
        this.pending.push(record);
        this.pendingWidth = width;
        if (width === this.expected) out.push(this.joined());
        return out;
      }
      out.push(...this.flush());
    }
    const row = this.classify(record);
    if (row.kind === "short" && !(record.flags & UNCLOSED_QUOTE)) {
      this.pending = [record];
      this.pendingWidth = record.cells.length;
    } else out.push(row);
    return out;
  }

  flush(): Row[] {
    const rows = this.pending.map((record) => this.classify(record));
    this.pending = [];
    return rows;
  }

  /**
   * Two short lines in a row could be one broken row or two incomplete ones. Only join
   * them when the first column has a clear pattern and the second line doesn't follow it.
   */
  private isRestOfRow(record: CsvRecord) {
    const first = this.kinds[0];
    return (
      record.cells.length < this.expected &&
      record.flags === 0 &&
      first !== null &&
      first !== "text" &&
      kindOf(record.cells[0]) !== first
    );
  }

  private joined(): Row {
    const pieces = this.pending.map((r) => r.cells);
    const row: Row = {
      line: this.pending[0].line,
      raw: this.pending.map((r) => r.raw).join("\n"),
      eol: this.pending[this.pending.length - 1].eol,
      cells: joinPieces(pieces, "\n"),
      pieces,
      kind: "broken",
    };
    this.pending = [];
    return row;
  }

  private classify(record: CsvRecord): Row {
    const { expected } = this;
    const { cells, flags, line, raw, eol } = record;
    const row = (kind: IssueKind | null, fixed = cells): Row => ({ line, raw, eol, cells: fixed, pieces: null, kind });
    if (cells.length === expected)
      return row(flags & UNCLOSED_QUOTE ? "unclosed" : flags & STRAY_QUOTE ? "stray" : null);

    if (expected > 1 && record.lineCount === 1)
      for (const other of DELIMITERS) {
        if (other === this.delimiter || !raw.includes(other)) continue;
        const reread = parseLine(raw, other);
        if (reread.cells.length === expected && reread.flags === 0) return row("separator", reread.cells);
      }
    if (cells.length < expected) return row("short");
    return cells.slice(expected).every((c) => c.trim() === "") ? row("trailing") : row("extra");
  }
}

function joinPieces(pieces: string[][], glue: string): string[] {
  const cells = [...pieces[0]];
  for (const piece of pieces.slice(1)) {
    cells[cells.length - 1] += glue + piece[0];
    cells.push(...piece.slice(1));
  }
  return cells;
}

const mergeAt = (cells: string[], column: number, expected: number, delimiter: string) => {
  const extra = cells.length - expected;
  return [...cells.slice(0, column), cells.slice(column, column + extra + 1).join(delimiter), ...cells.slice(column + extra + 1)];
};

function fix(row: Row, state: Pick<ColumnsState, "expected" | "facts">, options: ColumnsOptions) {
  const { expected } = state;
  let cells: string[] | null = row.cells;
  let highlighted: number[] = [];
  switch (row.kind) {
    case "extra":
      if (options.extra === "aside") cells = null;
      else if (options.extra === "merge") {
        const column = Math.min(options.mergeColumn, expected - 1);
        cells = mergeAt(row.cells, column, expected, state.facts.delimiter);
        highlighted = [column];
      }
      break;
    case "short":
      if (options.short === "aside") cells = null;
      else if (options.short === "pad") {
        const missing = expected - row.cells.length;
        cells = [...row.cells, ...Array<string>(missing).fill("")];
        highlighted = Array.from({ length: missing }, (_, i) => row.cells.length + i);
      }
      break;
    case "trailing":
      cells = row.cells.slice(0, expected);
      break;
    case "broken": {
      cells = joinPieces(row.pieces!, options.join);
      let at = 0;
      for (const piece of row.pieces!.slice(0, -1)) highlighted.push((at += piece.length - 1));
      break;
    }
    case "separator":
      highlighted = row.cells.map((_, i) => i);
      break;
    case "stray":
    case "unclosed":
      row.cells.forEach((c, i) => {
        if (c.includes('"')) highlighted.push(i);
      });
      break;
    case null:
      break;
  }
  if (cells && options.cellBreaks === "space") cells = cells.map((c) => c.replace(/\r\n|\n|\r/g, " "));
  return { cells, highlighted };
}

function suggestMerge(rows: Row[], state: Pick<ColumnsState, "expected" | "facts" | "kinds">): number | null {
  if (!rows.length) return null;
  const { expected, kinds } = state;
  const scores = Array.from({ length: expected }, (_, column) => {
    let fits = 0;
    for (const row of rows) {
      const cells = mergeAt(row.cells, column, expected, state.facts.delimiter);
      if (cells.every((c, i) => !kinds[i] || kinds[i] === "text" || !kindOf(c) || kindOf(c) === kinds[i]))
        // A comma inside text is usually followed by a space; a separator usually isn't.
        fits += row.cells.slice(column + 1, column + 1 + row.cells.length - expected).every((c) => c.startsWith(" ")) ? 1.5 : 1;
    }
    return fits / rows.length;
  });
  const best = Math.max(...scores);
  const winners = scores.filter((s) => s === best).length;
  return best >= 0.8 && winners === 1 ? scores.indexOf(best) : null;
}

const none = (): Record<IssueKind, number> => ({ extra: 0, short: 0, broken: 0, unclosed: 0, stray: 0, separator: 0, trailing: 0 });

export interface ColumnsReadOptions {
  expected?: number;
}

export const columns: Tool<ColumnsState, ColumnsReport, ColumnsOptions, ColumnsPreview> = {
  async analyze(blob, read, ctx) {
    const plan = await planRead(blob, read, ctx);
    const sample = await readSample(blob, plan);
    if (!sample.length) throw new UserError("This file only contains blank lines. There are no rows to check.");
    const headerColumns = sample[0].cells.length;
    const expected = Math.max((read as ColumnsReadOptions).expected ?? headerColumns, 1);
    const kinds = columnKinds(
      sample.slice(1).map((r) => r.cells).filter((c) => c.length === expected),
      expected,
    );

    const endings = new LineEndings();
    const classifier = new Classifier(plan.delimiter, expected, kinds);
    const counts = none();
    const samples: Record<IssueKind, Row[]> = { extra: [], short: [], broken: [], unclosed: [], stray: [], separator: [], trailing: [] };
    const widths = new Map<number, number>();
    let header: string[] | null = null;
    let rows = 0;
    let blankLines = 0;
    let cellBreakRows = 0;
    let formulaRows = 0;

    const take = (row: Row) => {
      rows++;
      if (row.cells.some((c) => /[\r\n]/.test(c)) && row.kind !== "broken") cellBreakRows++;
      if (row.cells.some(isFormulaLike)) formulaRows++;
      if (!row.kind) return;
      counts[row.kind]++;
      if (samples[row.kind].length < SAMPLES)
        samples[row.kind].push({
          ...row,
          raw: detach(row.raw),
          cells: row.cells.map(detach),
          pieces: row.pieces?.map((p) => p.map(detach)) ?? null,
        });
    };

    for await (const batch of readRecords(blob, plan, ctx, expected)) {
      for (const record of batch) {
        endings.add(record.eol);
        if (record.blank && (!header || expected !== 1)) {
          blankLines++;
          continue;
        }
        if (!header) {
          header = record.cells.map(detach);
          continue;
        }
        widths.set(record.cells.length, (widths.get(record.cells.length) ?? 0) + 1);
        classifier.push(record).forEach(take);
      }
    }
    classifier.flush().forEach(take);
    if (!header) throw new UserError("This file only contains blank lines. There are no rows to check.");
    if (!rows) throw new UserError("This file has a header but no rows below it, so there is nothing to check.");

    const facts: FileFacts = {
      ...plan,
      bytes: blob.size,
      rows,
      columns: headerFor(header, expected),
      blankLines,
      mixedLineEndings: endings.mixed,
    };
    const state: ColumnsState = { facts, expected, kinds, eol: endings.main, counts, samples };
    return {
      state,
      report: {
        facts,
        expected,
        headerColumns,
        widths: [...widths].map(([columns, count]) => ({ columns, rows: count })).sort((a, b) => b.rows - a.rows).slice(0, 6),
        counts,
        problemRows: Object.values(counts).reduce((a, b) => a + b, 0),
        cellBreakRows,
        formulaRows,
        suggestedMerge: suggestMerge(samples.extra, state),
      },
    };
  },

  preview(state, options) {
    const samples = {} as Record<IssueKind, FixedRow[]>;
    for (const kind of issueKinds)
      samples[kind] = state.samples[kind].map((row) => ({
        line: row.line,
        kind,
        raw: row.raw.slice(0, 2000),
        ...fix(row, state, options),
      }));
    const { extra, short } = state.counts;
    return {
      samples,
      toReview: (options.extra === "aside" ? extra : 0) + (options.short === "aside" ? short : 0),
      stillUneven: (options.extra === "keep" ? extra : 0) + (options.short === "keep" ? short : 0),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, expected, eol } = state;
    const { delimiter } = facts;
    const safe = options.exact ? (c: string) => c : escapeFormula;
    const classifier = new Classifier(delimiter, expected, state.kinds);
    const fixed = new TextBlob(facts.hasBom);
    const review = new TextBlob(facts.hasBom);
    review.write(csvRow(["line_number", "problem", "original_row"], ",") + eol);
    let sawHeader = false;
    let changed = 0;
    let seen = 0;
    let formulas = 0;

    const take = (row: Row) => {
      if (fixed.rows >= maxRows) return;
      seen++;
      const { cells } = fix(row, state, options);
      if (!cells) {
        const problem = `Expected ${expected} columns, found ${row.cells.length}`;
        review.write(`${row.line},${csvCell(problem, ",")},${csvCell(safe(row.raw), ",")}${eol}`);
        review.rows++;
        return;
      }
      const kept = (row.kind === "extra" && options.extra === "keep") || (row.kind === "short" && options.short === "keep");
      const hasFormula = !options.exact && cells.some(isFormulaLike);
      const flattened = options.cellBreaks === "space" && row.cells.some((c) => /[\r\n]/.test(c));
      if (hasFormula) formulas++;
      if ((row.kind && !kept) || hasFormula || flattened) {
        changed++;
        fixed.write(csvRow(cells.map(safe), delimiter) + eol);
      } else fixed.write(row.raw + eol);
      fixed.rows++;
    };

    for await (const batch of readRecords(blob, facts, ctx, expected)) {
      for (const record of batch) {
        if (record.blank && (!sawHeader || expected !== 1)) continue;
        if (!sawHeader) {
          sawHeader = true;
          fixed.write(csvRow(facts.columns.map(safe), delimiter) + eol);
          continue;
        }
        classifier.push(record).forEach(take);
      }
      if (fixed.rows >= maxRows) break;
    }
    classifier.flush().forEach(take);

    const base = baseName(fileName);
    const files: OutputFile[] = [{ name: `${base}-fixed.csv`, blob: fixed.finish(), rows: fixed.rows }];
    if (review.rows) files.push({ name: `${base}-needs-review.csv`, blob: review.finish(), rows: review.rows });

    const notes = conversionNotes(facts);
    if (review.rows)
      notes.push(`${plural(review.rows, "row")} moved to a separate review file with the original line numbers.`);
    if (facts.mixedLineEndings) notes.push("Mixed line endings were made the same throughout.");
    if (formulas) notes.push(`${plural(formulas, "row")} had an apostrophe added so a spreadsheet won't run a cell as a formula.`);
    if (options.exact) notes.push("Exact copy: cells that look like formulas were left as they are.");
    if (seen < facts.rows) notes.push(freeLimitNote(facts.rows - seen));
    return {
      files,
      summary: {
        read: facts.rows,
        changed,
        removed: 0,
        skipped: facts.rows - fixed.rows,
        written: fixed.rows,
        notes,
      },
    };
  },
};

/** Header cells, trimmed or extended to the chosen column count. */
function headerFor(header: string[], expected: number): string[] {
  if (header.length > expected && header.slice(expected).every((c) => c.trim() === "")) return header.slice(0, expected);
  return header.concat(Array.from({ length: Math.max(0, expected - header.length) }, (_, i) => `Column ${header.length + i + 1}`));
}
