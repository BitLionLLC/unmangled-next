import { plural } from "../format";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { columnName, conversionNotes, eachRow, formulaNotes, freeLimitNote, inFile, looseName, phase, rowWriter, scan } from "./shared";
import type { FileFacts, OutputFile, Tool } from "./types";

/** One column of the merged file, and where each file's values for it come from. */
export interface MergeColumn {
  name: string;
  /** For each file, the position of its column, or null for an empty cell. */
  from: (number | null)[];
}

export interface MergeOptions {
  columns: MergeColumn[];
  /** Add a column that says which file each row came from. */
  source: boolean;
  exact: boolean;
}

export interface MergeReport {
  /** The first file, whose separator and line endings the result uses. */
  facts: FileFacts;
  each: FileFacts[];
  columns: MergeColumn[];
  /** Headings that were matched although they are spelled differently. */
  similar: { file: number; name: string; as: string }[];
  /** Rows with more values than their file has headings. They go to a separate file. */
  extraRows: number;
  formulaRows: number;
}

export interface MergePreview {
  rows: { file: number; line: number; cells: string[] }[];
  /** Columns that no column of the result uses. */
  leftOut: { file: number; column: number }[];
}

interface MergeState {
  each: FileFacts[];
  eol: string;
  samples: { file: number; line: number; cells: string[] }[];
}

const SAMPLES = 3;

/** Lines columns up by heading: first exactly, then ignoring case, spaces, and punctuation. */
export function matchColumns(headers: string[][]): Pick<MergeReport, "columns" | "similar"> {
  const columns: MergeColumn[] = [];
  const similar: MergeReport["similar"] = [];
  headers.forEach((header, file) => {
    const waiting = new Set(header.keys());
    const place = (test: (a: string, b: string) => boolean, loose: boolean) => {
      for (const column of waiting) {
        const name = header[column].trim();
        const match = name && columns.find((c) => c.from[file] === null && test(c.name.trim(), name));
        if (!match) continue;
        match.from[file] = column;
        waiting.delete(column);
        if (loose) similar.push({ file, name, as: match.name });
      }
    };
    place((a, b) => a === b, false);
    place((a, b) => looseName(a) !== "" && looseName(a) === looseName(b), true);
    for (const column of waiting)
      columns.push({ name: columnName(header, column), from: headers.map((_, i) => (i === file ? column : null)) });
  });
  return { columns, similar };
}

export const hasExtra = (cells: string[], width: number) => cells.length > width && cells.slice(width).some((c) => c.trim());

const place = (columns: MergeColumn[], file: number, cells: string[]) =>
  columns.map(({ from }) => (from[file] === null ? "" : (cells[from[file]] ?? "")));

export const merge: Tool<MergeState, MergeReport, MergeOptions, MergePreview> = {
  async analyze(blob, read, ctx, files = [blob as File]) {
    const each: FileFacts[] = [];
    const samples: MergeState["samples"] = [];
    let eol = "\n";
    let extraRows = 0;
    let formulaRows = 0;
    for (const [file, source] of files.entries()) {
      let width = 0;
      const result = await inFile(file, scan(
        source, read.each?.[file] ?? {}, phase(ctx, file / files.length, (file + 1) / files.length),
        ({ cells, line }, row) => {
          if (cells.some(isFormulaLike)) formulaRows++;
          if (hasExtra(cells, width)) extraRows++;
          else if (row < SAMPLES) samples.push({ file, line, cells: cells.map(detach) });
        },
        (header) => void (width = header.length),
      ));
      if (!file) eol = result.eol;
      each.push(result.facts);
    }
    return {
      state: { each, eol, samples },
      report: { facts: each[0], each, ...matchColumns(each.map((f) => f.columns)), extraRows, formulaRows },
    };
  },

  preview({ each, samples }, { columns }) {
    return {
      rows: samples.map(({ file, line, cells }) => ({ file, line, cells: place(columns, file, cells) })),
      leftOut: each.flatMap((facts, file) =>
        facts.columns.flatMap((_, column) => (columns.some((c) => c.from[file] === column) ? [] : [{ file, column }]))),
    };
  },

  async run(blob, state, { options, maxRows }, ctx, files = [blob as File]) {
    const { each, eol } = state;
    const { columns, source } = options;
    const writer = rowWriter(each[0].delimiter, options.exact);
    const out = new TextBlob(each[0].hasBom);
    const review = new TextBlob(each[0].hasBom);
    out.write(writer.row([...columns.map((c) => c.name), ...(source ? ["source_file"] : [])]) + eol);
    review.write(writer.row(["source_file", "line_number", "values"]) + eol);
    writer.formulas = 0;
    let changed = 0;
    for (const [file, facts] of each.entries()) {
      const { name } = files[file];
      await eachRow(files[file], facts, phase(ctx, file / each.length, (file + 1) / each.length), ({ cells, line }) => {
        if (out.rows >= maxRows) return false;
        if (hasExtra(cells, facts.columns.length)) {
          review.write(writer.row([name, String(line), ...cells]) + eol);
          review.rows++;
          return;
        }
        const before = writer.formulas;
        const row = place(columns, file, cells);
        if (source) row.push(name);
        out.write(writer.row(row) + eol);
        out.rows++;
        if (writer.formulas > before) changed++;
      });
      if (out.rows >= maxRows) break;
    }

    const read = each.reduce((sum, f) => sum + f.rows, 0);
    const output: OutputFile[] = [{ name: "merged.csv", blob: out.finish(), rows: out.rows }];
    if (review.rows) output.push({ name: "merged-needs-review.csv", blob: review.finish(), rows: review.rows });
    const notes = [`${plural(each.length, "file")} merged into ${plural(columns.length + (source ? 1 : 0), "column")}.`];
    each.forEach((facts, file) => {
      const left = facts.columns.flatMap((_, i) => (columns.some((c) => c.from[file] === i) ? [] : [columnName(facts.columns, i)]));
      if (left.length) notes.push(`Left out of file ${file + 1}, as you chose: ${left.join(", ")}.`);
      notes.push(...conversionNotes(facts).map((note) => `File ${file + 1}: ${note}`));
    });
    if (review.rows)
      notes.push(`${plural(review.rows, "row")} had more values than headings, so ${review.rows === 1 ? "it was" : "they were"} saved in a separate file.`);
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    const skipped = read - out.rows;
    if (skipped > review.rows) notes.push(freeLimitNote(skipped - review.rows));
    return { files: output, summary: { read, changed, removed: 0, skipped, written: out.rows, notes } };
  },
};
