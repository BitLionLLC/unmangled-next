import { limits } from "@/config/site";
import { IntList, normalizer, rowKey } from "../csv/keys";
import { planRead, readSample } from "../csv/read";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { UserError } from "../errors";
import { baseName, formatBytes, plural } from "../format";
import { hasExtra } from "./merge";
import { columnName, conversionNotes, eachRow, formulaNotes, freeLimitNote, inFile, looseName, phase, rowWriter, scan } from "./shared";
import type { AnalyzeOptions, FileFacts, OutputFile, Tool } from "./types";

/** A column of the main file, and the column of the other file that holds the same IDs. */
export type Pair = [main: number, other: number];

export interface LookupOptions {
  /** Columns to bring over from the other file. */
  add: number[];
  /** What to do when several different rows have the ID. Empty means not decided yet. */
  repeated: "" | "first" | "last" | "every" | "empty";
  unmatched: "keep" | "separate";
  exact: boolean;
}

export interface LookupReport {
  /** The main file, whose separator and line endings the result uses. */
  facts: FileFacts;
  each: FileFacts[];
  pairs: Pair[];
  matched: number;
  unmatched: number;
  /** Rows of the main file without an ID. They count as unmatched too. */
  blankKeys: number;
  /** Unmatched rows that would match if spaces, capital letters, and leading zeros were ignored. */
  nearly: number;
  /** Matched rows whose ID is on several different rows of the other file. */
  repeated: number;
  /** Rows that "every" adds beyond one for each. */
  more: number;
  /** Rows of the other file that no row asked for. */
  unused: number;
  /** Rows with more values than their file has headings. */
  extraRows: number;
  otherExtraRows: number;
  formulaRows: number;
}

export interface LookupSample {
  line: number;
  key: string[];
  /** The added values, or null when nothing is added. */
  added: string[] | null;
  status: "matched" | "none" | "blank" | "repeated" | "undecided";
}

export interface LookupPreview {
  /** Names of the added columns, changed where the main file already has that name. */
  added: string[];
  rows: LookupSample[];
  total: number;
  blocked: string | null;
}

interface LookupState {
  each: FileFacts[];
  eol: string;
  pairs: Pair[];
  matching: Matching;
  /** The first row for each ID, as a position in `rows`. */
  first: Map<string, number>;
  /** The next different row with the same ID, or -1. */
  next: IntList;
  /** For the first row of an ID: how many rows share it, and which is the last. */
  count: IntList;
  tail: IntList;
  /** The other file's rows as JSON, which takes far less memory than lists of cells. */
  rows: string[];
  samples: { line: number; cells: string[] }[];
  extraRows: number;
  more: number;
  repeated: number;
}

type Matching = Pick<AnalyzeOptions, "trim" | "ignoreCase" | "ignoreZeros">;

/** Makes values comparable. "00412" and "412" count as the same only when asked to. */
function comparer(matching: Matching) {
  const plain = normalizer(matching);
  return (value: string) => {
    const text = plain(value);
    return matching.ignoreZeros && /^\s*0+\d+\s*$/.test(text) ? text.replace(/^(\s*)0+(?=\d)/, "$1") : text;
  };
}
const LOOSE: Matching = { trim: true, ignoreCase: true, ignoreZeros: true };
const ID_NAME = /(^|[^a-z])(id|sku|key|code|number|no|email|handle|upc|ean)s?$|Id$/i;

/** The two columns most likely to hold the same IDs: their values meet, and the other file rarely repeats one. */
export function suggestPair(main: string[][], other: string[][]): Pair {
  const same = comparer(LOOSE);
  const valuesOf = (rows: string[][], column: number) => rows.slice(1, 2001).map((r) => same(r[column] ?? "")).filter(Boolean);
  const targets = other[0].slice(0, 200).map((name, i) => {
    const values = valuesOf(other, i);
    const set = new Set(values);
    return { name, set, unique: values.length ? set.size / values.length : 0 };
  });
  let best: Pair = [0, 0];
  let most = -1;
  main[0].slice(0, 200).forEach((name, i) => {
    const values = valuesOf(main, i);
    targets.forEach((target, j) => {
      const met = values.length ? values.filter((v) => target.set.has(v)).length / values.length : 0;
      const named = looseName(name) !== "" && looseName(name) === looseName(target.name);
      const score = met * target.unique + (named ? 0.3 : 0) + (ID_NAME.test(name.trim()) ? 0.1 : 0) + (ID_NAME.test(target.name.trim()) ? 0.1 : 0);
      if (score > most + 1e-9) [best, most] = [[i, j], score];
    });
  });
  return best;
}

/** Positions of the rows that share an ID, starting from the first. */
function chain({ next }: Pick<LookupState, "next">, start: number, most = Infinity): number[] {
  const found: number[] = [];
  for (let at = start; at >= 0 && found.length < most; at = next.at(at)) found.push(at);
  return found;
}

/** Names that the main file doesn't use yet: a second "price" becomes "price_2". */
export function addedNames(main: string[], other: string[], add: number[]): string[] {
  const used = new Set(main.map((name) => name.trim().toLowerCase()));
  return add.map((column) => {
    const name = columnName(other, column);
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name}_${n}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

const totalRows = ({ each, extraRows, more }: LookupState, { repeated }: LookupOptions) => each[0].rows - extraRows + (repeated === "every" ? more : 0);

/** The rows of the other file to take for one row, or what stands in the way. */
function choose(state: LookupState, key: string | null, repeated: LookupOptions["repeated"]): { status: LookupSample["status"]; rows: number[] } {
  if (key === null) return { status: "blank", rows: [] };
  const start = state.first.get(key);
  if (start === undefined) return { status: "none", rows: [] };
  if (state.next.at(start) < 0) return { status: "matched", rows: [start] };
  if (repeated === "" || repeated === "empty") return { status: repeated ? "repeated" : "undecided", rows: [] };
  return { status: "repeated", rows: repeated === "first" ? [start] : repeated === "last" ? [state.tail.at(start)] : chain(state, start) };
}

export const lookup: Tool<LookupState, LookupReport, LookupOptions, LookupPreview> = {
  async analyze(blob, read, ctx, files = [blob as File]) {
    if (files.length !== 2) throw new UserError("Choose two files: your list, and the file to look things up in.");
    if (files[1].size > limits.lookupBytes)
      throw new UserError(`The file to look in is ${formatBytes(files[1].size)}. This tool holds that file in memory, so it stops at ${formatBytes(limits.lookupBytes)}. The main file can be any size.`);
    const heads = await Promise.all(files.map((file, i) => inFile(i, (async () => {
      const plan = await planRead(file, read.each?.[i] ?? {}, phase(ctx, 0, 0));
      const rows = (await readSample(file, plan)).map((r) => r.cells);
      if (!rows.length) throw new UserError("This file only contains blank lines. There are no rows to match.");
      return rows;
    })())));
    const [mainWidth, otherWidth] = heads.map((rows) => rows[0].length);
    const chosen = read.pairs?.filter(([a, b]) => a < mainWidth && b < otherWidth) ?? [];
    const pairs = chosen.length ? chosen : [suggestPair(heads[0], heads[1])];
    const matching: Matching = { trim: read.trim, ignoreCase: read.ignoreCase, ignoreZeros: read.ignoreZeros };
    const same = comparer(matching);
    const loosely = comparer(LOOSE);
    const strictest = !(matching.trim && matching.ignoreCase && matching.ignoreZeros);

    const first = new Map<string, number>();
    const [next, count, tail] = [new IntList(), new IntList(), new IntList()];
    const rows: string[] = [];
    const loose = new Set<string>();
    let formulaRows = 0;
    let otherExtraRows = 0;
    const otherKeys = pairs.map(([, b]) => b);
    const other = await inFile(1, scan(files[1], read.each?.[1] ?? {}, phase(ctx, 0, 0.5), ({ cells }) => {
      if (hasExtra(cells, otherWidth)) otherExtraRows++;
      const key = rowKey(cells, otherKeys, same);
      if (key === null) return;
      if (strictest) loose.add(rowKey(cells, otherKeys, loosely)!);
      const row = JSON.stringify(cells.slice(0, otherWidth));
      const start = first.get(key);
      // The same row twice is no reason to ask which one counts. The limit keeps very common IDs fast.
      if (start !== undefined && chain({ next }, start, 50).some((at) => rows[at] === row)) return;
      const at = rows.length;
      rows.push(detach(row));
      next.push(-1);
      count.push(1);
      tail.push(at);
      if (start === undefined) return void first.set(key, at);
      next.set(tail.at(start), at);
      tail.set(start, at);
      count.set(start, count.at(start) + 1);
    }));

    const used = new Uint8Array(rows.length);
    const samples: LookupState["samples"] = [];
    const taken = { matched: 0, none: 0, repeated: 0 };
    let [matched, unmatched, blankKeys, nearly, repeated, more, extraRows] = [0, 0, 0, 0, 0, 0, 0];
    const mainKeys = pairs.map(([a]) => a);
    const main = await inFile(0, scan(files[0], read.each?.[0] ?? {}, phase(ctx, 0.5, 1), ({ cells, line }) => {
      if (cells.some(isFormulaLike)) formulaRows++;
      if (hasExtra(cells, mainWidth)) return void extraRows++;
      const key = rowKey(cells, mainKeys, same);
      const start = key === null ? undefined : first.get(key);
      let kind: keyof typeof taken = "none";
      if (start === undefined) {
        unmatched++;
        if (key === null) blankKeys++;
        else if (strictest && loose.has(rowKey(cells, mainKeys, loosely)!)) nearly++;
      } else {
        matched++;
        kind = "matched";
        used[start] = 1;
        if (next.at(start) >= 0) {
          kind = "repeated";
          repeated++;
          more += count.at(start) - 1;
        }
      }
      if (taken[kind]++ < 8) samples.push({ line, cells: cells.map(detach) });
    }));

    let unused = 0;
    for (const start of first.values()) if (!used[start]) unused += count.at(start);
    const each = [main.facts, other.facts];
    return {
      state: { each, eol: main.eol, pairs, matching, first, next, count, tail, rows, samples, extraRows, more, repeated },
      report: { facts: each[0], each, pairs, matched, unmatched, blankKeys, nearly, repeated, more, unused, extraRows, otherExtraRows, formulaRows },
    };
  },

  preview(state, options) {
    const { each, pairs, samples } = state;
    const same = comparer(state.matching);
    const undecided = state.repeated > 0 && options.repeated === "";
    return {
      added: addedNames(each[0].columns, each[1].columns, options.add),
      rows: samples.flatMap(({ line, cells }): LookupSample[] => {
        const { status, rows } = choose(state, rowKey(cells, pairs.map(([a]) => a), same), options.repeated);
        const key = pairs.map(([a]) => cells[a] ?? "");
        if (!rows.length) return [{ line, key, added: null, status }];
        return rows.slice(0, 5).map((at) => {
          const from = JSON.parse(state.rows[at]) as string[];
          return { line, key, added: options.add.map((c) => from[c] ?? ""), status };
        });
      }),
      total: totalRows(state, options),
      blocked: !options.add.length
        ? "Choose at least one column to add."
        : undecided
          ? "Choose what to do with IDs that are on more than one row of the second file first."
          : null,
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx, files = [blob as File]) {
    const { each, eol, pairs } = state;
    const [main, other] = each;
    const same = comparer(state.matching);
    const keys = pairs.map(([a]) => a);
    const width = main.columns.length;
    const names = addedNames(main.columns, other.columns, options.add);
    const empty = names.map(() => "");
    const writer = rowWriter(main.delimiter, options.exact);
    const start = (header: string[]) => {
      const out = new TextBlob(main.hasBom);
      out.write(writer.row(header) + eol);
      return out;
    };
    const out = start([...main.columns, ...names]);
    const missing = start(main.columns);
    const review = start(["line_number", ...main.columns]);
    writer.formulas = 0;
    const seen = { matched: 0, unmatched: 0, repeated: 0 };
    let written = 0;
    const fit = (cells: string[]) => Array.from({ length: width }, (_, i) => cells[i] ?? "");
    await eachRow(files[0], main, ctx, ({ cells, line }) => {
      if (written >= maxRows) return false;
      if (hasExtra(cells, width)) {
        review.write(writer.row([String(line), ...cells]) + eol);
        review.rows++;
        return;
      }
      const row = fit(cells);
      const { status, rows } = choose(state, rowKey(cells, keys, same), options.repeated);
      const lost = status === "none" || status === "blank";
      if (lost) seen.unmatched++;
      else seen.matched++;
      if (status === "repeated") seen.repeated++;
      if (lost && options.unmatched === "separate") {
        missing.write(writer.row(row) + eol);
        missing.rows++;
        written++;
        return;
      }
      const sources = rows.length ? rows.map((at) => JSON.parse(state.rows[at]) as string[]) : [null];
      for (const from of sources) {
        if (written >= maxRows) return false;
        out.write(writer.row([...row, ...(from ? options.add.map((c) => from[c] ?? "") : empty)]) + eol);
        out.rows++;
        written++;
      }
    });

    const base = baseName(fileName);
    const output: OutputFile[] = [{ name: `${base}-matched.csv`, blob: out.finish(), rows: out.rows }];
    if (missing.rows) output.push({ name: `${base}-no-match.csv`, blob: missing.finish(), rows: missing.rows });
    if (review.rows) output.push({ name: `${base}-needs-review.csv`, blob: review.finish(), rows: review.rows });
    const total = totalRows(state, options);
    const notes = [
      `Rows were matched by ${pairs.map(([a, b]) => `“${columnName(main.columns, a)}” in the main file and “${columnName(other.columns, b)}” in the other`).join(", and ")}.`,
      `Added: ${names.join(", ")}.`,
    ];
    const ignored = [state.matching.trim && "spaces around values", state.matching.ignoreCase && "capital letters", state.matching.ignoreZeros && "leading zeros"].filter(Boolean);
    if (ignored.length) notes.push(`Ignored while matching: ${ignored.join(", ")}.`);
    if (seen.unmatched)
      notes.push(`${plural(seen.unmatched, "row")} had no match and ${options.unmatched === "separate" ? `${seen.unmatched === 1 ? "was" : "were"} saved in a separate file` : `${seen.unmatched === 1 ? "has" : "have"} empty cells in the added columns`}.`);
    if (seen.repeated)
      notes.push(`${plural(seen.repeated, "row")} matched several rows, and ${{ first: "the first one was used", last: "the last one was used", every: "each match got its own row", empty: "the added cells were left empty", "": "" }[options.repeated]}.`);
    if (review.rows) notes.push(`${plural(review.rows, "row")} had more values than headings, so ${review.rows === 1 ? "it was" : "they were"} saved in a separate file.`);
    each.forEach((facts, i) => notes.push(...conversionNotes(facts).map((note) => `${i ? "File to look in" : "Main file"}: ${note}`)));
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (total > written) notes.push(freeLimitNote(total - written));
    return {
      files: output,
      summary: {
        read: main.rows, changed: seen.matched, removed: 0, skipped: total - written, written, notes,
        counts: [["Rows in the main file", main.rows], ["Rows matched", seen.matched], ["Rows without a match", seen.unmatched], ["Rows written", written], ["Rows not included", total - written], ["Rows to review", review.rows]],
      },
    };
  },
};
