import { baseName, plural } from "../format";
import { compactKey, IntList, normalizer, rowKey } from "../csv/keys";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { conversionNotes, eachRow, formulaNotes, freeLimitNote, phase, rowWriter, scan } from "./shared";
import type { FileFacts, OutputFile, Tool } from "./types";

export interface DuplicatesOptions {
  keep: "first" | "last" | "fullest";
  /** Rows picked by hand, by group. They win over `keep`. */
  picks: Record<number, number>;
  exact: boolean;
}

export interface DuplicatesReport {
  facts: FileFacts;
  /** Columns that were compared. */
  columns: number[];
  trim: boolean;
  ignoreCase: boolean;
  groups: number;
  /** Rows that repeat an earlier one, which is how many can be removed. */
  duplicateRows: number;
  /** Rows with nothing in the compared columns. These are never called duplicates. */
  blankKeyRows: number;
  formulaRows: number;
}

export interface GroupRow {
  row: number;
  line: number;
  cells: string[];
}

export interface DuplicatesPreview {
  groups: { id: number; size: number; rows: GroupRow[]; kept: number }[];
}

interface DuplicatesState {
  facts: FileFacts;
  eol: string;
  /** For each row, its group number plus one, or 0. */
  groupOf: IntList;
  first: IntList;
  last: IntList;
  fullest: IntList;
  size: IntList;
  samples: GroupRow[][];
}

const SAMPLE_GROUPS = 30;
const SAMPLE_ROWS = 8;

const keptRow = (state: DuplicatesState, options: DuplicatesOptions, group: number) =>
  options.picks[group] ?? state[options.keep].at(group);

export const duplicates: Tool<DuplicatesState, DuplicatesReport, DuplicatesOptions, DuplicatesPreview> = {
  async analyze(blob, read, ctx) {
    const trim = read.trim ?? false;
    const ignoreCase = read.ignoreCase ?? false;
    const normalize = normalizer({ trim, ignoreCase });
    /** The row that first had this value, or minus the group number once there are two. */
    const seen = new Map<string, number>();
    const [groupOf, filled, first, last, fullest, size] = Array.from({ length: 6 }, () => new IntList());
    const wanted: number[][] = [];
    let columns: number[] = [];
    let duplicateRows = 0;
    let blankKeyRows = 0;
    let formulaRows = 0;
    let widest = 0;

    const add = (group: number, row: number) => {
      groupOf.set(row, group + 1);
      last.set(group, row);
      size.set(group, size.at(group) + 1);
      if (filled.at(row) > filled.at(fullest.at(group))) fullest.set(group, row);
      if (group < SAMPLE_GROUPS && wanted[group].length < SAMPLE_ROWS) wanted[group].push(row);
    };

    const { facts, eol } = await scan(
      blob, read, phase(ctx, 0, 0.7),
      ({ cells }, row) => {
        groupOf.push(0);
        filled.push(cells.reduce((n, c) => n + (c.trim() ? 1 : 0), 0));
        if (cells.some(isFormulaLike)) formulaRows++;
        widest = Math.max(widest, cells.length);
        let key = rowKey(cells, columns, normalize);
        if (key === null) {
          blankKeyRows++;
          return;
        }
        // Comparing every column has to include values beyond the header too.
        if (!read.columns && cells.length > columns.length) key = compactKey(`${key}+${cells.slice(columns.length).map(normalize).join("\0")}`);
        const before = seen.get(key);
        if (before === undefined) {
          seen.set(key, row);
          return;
        }
        duplicateRows++;
        if (before < 0) return add(-before - 1, row);
        const group = size.length;
        size.push(1);
        for (const list of [first, last, fullest]) list.push(before);
        groupOf.set(before, group + 1);
        if (group < SAMPLE_GROUPS) wanted[group] = [before];
        seen.set(key, -group - 1);
        add(group, row);
      },
      (header) => {
        columns = (read.columns ?? header.map((_, i) => i)).filter((c) => c < header.length);
        if (!columns.length) columns = header.map((_, i) => i);
      },
    );
    seen.clear();

    const place = new Map(wanted.flatMap((rows, group) => rows.map((row) => [row, group] as const)));
    const samples: GroupRow[][] = wanted.map(() => []);
    let left = place.size;
    if (left)
      await eachRow(blob, facts, phase(ctx, 0.7, 1), ({ cells, line }, row) => {
        const group = place.get(row);
        if (group === undefined) return;
        samples[group].push({ row, line, cells: cells.map(detach) });
        return --left > 0;
      });
    return {
      state: { facts, eol, groupOf, first, last, fullest, size, samples },
      report: { facts, columns, trim, ignoreCase, groups: size.length, duplicateRows, blankKeyRows, formulaRows },
    };
  },

  preview(state, options) {
    return {
      groups: state.samples.map((rows, id) => ({ id, size: state.size.at(id), rows, kept: keptRow(state, options, id) })),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol, groupOf } = state;
    const writer = rowWriter(facts.delimiter, options.exact);
    const out = new TextBlob(facts.hasBom);
    const removed = new TextBlob(facts.hasBom);
    out.write(writer.row(facts.columns) + eol);
    removed.write(writer.row(["line_number", ...facts.columns]) + eol);
    writer.formulas = 0;
    let changed = 0;
    await eachRow(blob, facts, ctx, ({ cells, raw, line }, row) => {
      if (out.rows >= maxRows) return false;
      const group = groupOf.at(row) - 1;
      if (group >= 0 && keptRow(state, options, group) !== row) {
        removed.write(writer.row([String(line), ...cells]) + eol);
        removed.rows++;
        return;
      }
      const before = writer.formulas;
      out.write(writer.row(cells, raw) + eol);
      out.rows++;
      if (writer.formulas > before) changed++;
    });

    const base = baseName(fileName);
    const files: OutputFile[] = [{ name: `${base}-no-duplicates.csv`, blob: out.finish(), rows: out.rows }];
    if (removed.rows) files.push({ name: `${base}-removed-rows.csv`, blob: removed.finish(), rows: removed.rows });
    const notes = conversionNotes(facts);
    if (removed.rows)
      notes.push(`${plural(removed.rows, "duplicate row")} removed. ${removed.rows === 1 ? "It is" : "They are"} saved in a separate file with the original line numbers.`);
    if (facts.mixedLineEndings) notes.push("Mixed line endings were made the same throughout.");
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    const skipped = facts.rows - out.rows - removed.rows;
    if (skipped) notes.push(freeLimitNote(skipped));
    return { files, summary: { read: facts.rows, changed, removed: removed.rows, skipped, written: out.rows, notes } };
  },
};
