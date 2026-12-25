import { limits } from "@/config/site";
import { UserError } from "../errors";
import { IntList, mix, normalizer, rowKey } from "../csv/keys";
import { planRead, readSample } from "../csv/read";
import type { Context } from "../csv/source";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { conversionNotes, eachRow, formulaNotes, freeLimitNote, inFile, looseName, phase, rowWriter, scan } from "./shared";
import type { AnalyzeOptions, FileFacts, OutputFile, Tool } from "./types";

export interface CompareOptions {
  exact: boolean;
}

/** A column both files have, by its position in each. */
export interface SharedColumn {
  name: string;
  old: number;
  new: number;
}

export interface CompareReport {
  facts: FileFacts;
  each: FileFacts[];
  shared: SharedColumn[];
  /** Positions in the old file of the columns that identify a row. */
  keys: number[];
  onlyOld: string[];
  onlyNew: string[];
  added: number;
  removed: number;
  changed: number;
  same: number;
  /** Single values that differ, over all changed rows. */
  changedCells: number;
  byColumn: { name: string; rows: number }[];
  /** Rows that can't be matched because their key is blank or repeated. */
  notCompared: number;
  blankKeys: number;
  formulaRows: number;
}

export interface CompareSample {
  oldLine: number;
  newLine: number;
  key: string;
  cells: { name: string; before: string; after: string }[];
}

export interface ComparePreview {
  changed: CompareSample[];
  added: { line: number; cells: string[] }[];
  removed: { line: number; cells: string[] }[];
}

const SAME = 0;
const ONLY_HERE = 1;
const CHANGED = 2;
const UNMATCHED = 3;

interface Side {
  facts: FileFacts;
  eol: string;
  status: Uint8Array;
  /** The matching row in the other file, or -1. */
  mate: Int32Array;
}

interface CompareState {
  sides: [Side, Side];
  matching: Pick<AnalyzeOptions, "trim" | "ignoreCase">;
  keys: SharedColumn[];
  compared: SharedColumn[];
  samples: ComparePreview;
}

/** Values past the last heading are compared together, so a difference there is never missed. */
const EXTRA = "(no heading)";
const extraOf = (cells: string[], width: number) => (cells.length > width ? cells.slice(width).join(" | ").trim() : "");

function sharedColumns(old: string[], fresh: string[]): SharedColumn[] {
  const free = new Set(fresh.keys());
  const found = new Map<number, number>();
  for (const same of [(a: string, b: string) => a.trim() === b.trim(), (a: string, b: string) => looseName(a) === looseName(b)])
    old.forEach((name, i) => {
      if (found.has(i) || !name.trim()) return;
      const match = [...free].find((j) => same(name, fresh[j]) && fresh[j].trim());
      if (match === undefined) return;
      found.set(i, match);
      free.delete(match);
    });
  return [...found].sort((a, b) => a[0] - b[0]).map(([i, j]) => ({ name: old[i].trim(), old: i, new: j }));
}

/** The shared column most likely to identify a row: filled and never repeated in the first rows of both files. */
function suggestKey(shared: SharedColumn[], old: string[][], fresh: string[][]): SharedColumn {
  const unique = (rows: string[][], column: number) => {
    const values = rows.map((row) => row[column]?.trim() ?? "");
    return values.every(Boolean) && new Set(values).size === values.length;
  };
  const able = shared.filter((c) => unique(old, c.old) && unique(fresh, c.new));
  return able.find((c) => /(^|[^a-z])(id|sku|key|code|number|no|email|handle)s?$|Id$/i.test(c.name)) ?? able[0] ?? shared[0];
}

export const compare: Tool<CompareState, CompareReport, CompareOptions, ComparePreview> = {
  async analyze(blob, read, ctx, files = [blob as File]) {
    if (files.length !== 2) throw new UserError("Choose two files to compare.");
    const heads = await Promise.all(files.map((file, i) => inFile(i, (async () => {
      const plan = await planRead(file, read.each?.[i] ?? {}, phase(ctx, 0, 0));
      const rows = (await readSample(file, plan)).map((r) => r.cells);
      if (!rows.length) throw new UserError("This file only contains blank lines. There are no rows to compare.");
      return { header: rows[0], rows: rows.slice(1) };
    })())));
    const shared = sharedColumns(heads[0].header, heads[1].header);
    if (!shared.length)
      throw new UserError("These files have no heading in common, so their rows can't be matched. Check the separator, or rename a heading in one of them.");
    const chosen = shared.filter((c) => read.columns?.includes(c.old));
    const keys = chosen.length ? chosen : [suggestKey(shared, heads[0].rows, heads[1].rows)];
    const compared = shared.filter((c) => !keys.includes(c) && !read.skip?.includes(c.old));
    const width = compared.length + 1;
    const normalize = normalizer(read);
    let formulaRows = 0;
    let blankKeys = 0;
    let held = 0;

    const load = async (index: 0 | 1, part: Context) => {
      const side = index ? "new" : "old";
      const keyColumns = keys.map((c) => c[side]);
      const columns = compared.map((c) => c[side]);
      /** The row with this key, or -1 when several rows have it. */
      const rows = new Map<string, number>();
      const hashes = new IntList();
      /** A second check on the whole row, so a chance match between two values can't hide a change. */
      const whole = new IntList();
      const { facts, eol } = await inFile(index, scan(files[index], read.each?.[index] ?? {}, part, ({ cells }, row) => {
        if (cells.some(isFormulaLike)) formulaRows++;
        held += width;
        if (held > limits.compareCells) throw new UserError("These files are too large to compare on this device. Split them first, or leave out columns you don't need.");
        const values = [...columns.map((c) => normalize(cells[c] ?? "")), normalize(extraOf(cells, heads[index].header.length))];
        for (const value of values) hashes.push(mix(value, 0)[0] | 0);
        whole.push(mix(values.join("\0"), 7)[1] | 0);
        const key = rowKey(cells, keyColumns, normalize);
        if (key === null) blankKeys++;
        else rows.set(key, rows.has(key) ? -1 : row);
      }));
      const side_: Side = { facts, eol, status: new Uint8Array(facts.rows).fill(UNMATCHED), mate: new Int32Array(facts.rows).fill(-1) };
      return { side: side_, rows, hashes, whole };
    };
    const old = await load(0, phase(ctx, 0, 0.4));
    const fresh = await load(1, phase(ctx, 0.4, 0.8));

    const tally = new Array<number>(width).fill(0);
    let [added, removed, changed, same] = [0, 0, 0, 0];
    for (const [key, a] of old.rows) {
      const b = fresh.rows.get(key);
      if (a < 0 || b === -1) continue;
      if (b === undefined) {
        old.side.status[a] = ONLY_HERE;
        removed++;
        continue;
      }
      let differs = old.whole.at(a) !== fresh.whole.at(b);
      for (let i = 0; i < width; i++)
        if (old.hashes.at(a * width + i) !== fresh.hashes.at(b * width + i)) {
          tally[i]++;
          differs = true;
        }
      old.side.status[a] = fresh.side.status[b] = differs ? CHANGED : SAME;
      old.side.mate[a] = b;
      fresh.side.mate[b] = a;
      if (differs) changed++;
      else same++;
    }
    for (const [key, b] of fresh.rows)
      if (b >= 0 && !old.rows.has(key)) {
        fresh.side.status[b] = ONLY_HERE;
        added++;
      }

    const sides: CompareState["sides"] = [old.side, fresh.side];
    const state = { sides, keys, compared, matching: { trim: read.trim, ignoreCase: read.ignoreCase } };
    const samples = await findSamples(files, state, phase(ctx, 0.8, 1), { changed, added, removed });
    const count = (side: Side) => side.status.reduce((n, s) => n + (s === UNMATCHED ? 1 : 0), 0);
    const names = [...compared.map((c) => c.name), EXTRA];
    return {
      state: { ...state, samples },
      report: {
        facts: old.side.facts,
        each: sides.map((s) => s.facts),
        shared,
        keys: keys.map((c) => c.old),
        onlyOld: old.side.facts.columns.filter((_, i) => !shared.some((c) => c.old === i)),
        onlyNew: fresh.side.facts.columns.filter((_, i) => !shared.some((c) => c.new === i)),
        added, removed, changed, same,
        changedCells: tally.reduce((a, b) => a + b, 0),
        byColumn: names.map((name, i) => ({ name, rows: tally[i] })).filter((c) => c.rows).sort((a, b) => b.rows - a.rows),
        notCompared: count(old.side) + count(fresh.side),
        blankKeys,
        formulaRows,
      },
    };
  },

  preview: (state) => state.samples,

  async run(blob, state, { options, maxRows }, ctx, files = [blob as File]) {
    const [old, fresh] = state.sides;
    const writer = rowWriter(old.facts.delimiter, options.exact);
    const { eol } = old;
    const start = (header: string[]) => {
      const out = new TextBlob(old.facts.hasBom || fresh.facts.hasBom);
      out.write(writer.row(header) + eol);
      return out;
    };
    const keyNames = state.keys.map((c) => c.name);
    const changes = start([...keyNames, "old_line", "new_line", "column", "old_value", "new_value"]);
    const added = start(fresh.facts.columns);
    const removed = start(old.facts.columns);
    const loose = start(["file", "line_number", ...keyNames, "reason"]);
    writer.formulas = 0;
    let written = 0;
    let total = 0;
    const write = (out: TextBlob, cells: string[]) => {
      total++;
      if (written >= maxRows) return;
      out.write(writer.row(cells) + eol);
      out.rows++;
      written++;
    };
    const unmatched = (file: string, cells: string[], line: number, side: "old" | "new") => {
      const key = state.keys.map((c) => cells[c[side]] ?? "");
      write(loose, [file, String(line), ...key, key.some((k) => k.trim()) ? "The key appears more than once" : "The key is blank"]);
    };

    const before = new Map<number, { line: number; cells: string[] }>();
    await eachRow(files[0], old.facts, phase(ctx, 0, 0.5), ({ cells, line }, row) => {
      const status = old.status[row];
      if (status === CHANGED) before.set(row, { line, cells: cells.map(detach) });
      else if (status === ONLY_HERE) write(removed, cells);
      else if (status === UNMATCHED) unmatched("old", cells, line, "old");
    });
    await eachRow(files[1], fresh.facts, phase(ctx, 0.5, 1), ({ cells, line }, row) => {
      const status = fresh.status[row];
      if (status === ONLY_HERE) write(added, cells);
      else if (status === UNMATCHED) unmatched("new", cells, line, "new");
      else if (status === CHANGED) {
        const mate = before.get(fresh.mate[row])!;
        before.delete(fresh.mate[row]);
        const key = state.keys.map((c) => cells[c.new] ?? "");
        for (const cell of differences(state, mate.cells, cells)) write(changes, [...key, String(mate.line), String(line), cell.name, cell.before, cell.after]);
      }
    });

    const output: OutputFile[] = [];
    for (const [name, out] of [["changed-values", changes], ["added-rows", added], ["removed-rows", removed], ["not-compared", loose]] as const)
      if (out.rows) output.push({ name: `${name}.csv`, blob: out.finish(), rows: out.rows });
    const count = (side: Side, status: number) => side.status.reduce((n, s) => n + (s === status ? 1 : 0), 0);
    const counts: [string, number][] = [
      ["Rows in the old file", old.facts.rows],
      ["Rows in the new file", fresh.facts.rows],
      ["Rows added", count(fresh, ONLY_HERE)],
      ["Rows removed", count(old, ONLY_HERE)],
      ["Rows changed", count(fresh, CHANGED)],
      ["Rows not compared", count(old, UNMATCHED) + count(fresh, UNMATCHED)],
    ];
    const notes = [`Rows were matched by ${keyNames.join(" and ")}.`, "In the list of changed values, each line is one value that differs."];
    if (state.matching.trim) notes.push("Spaces around values were ignored.");
    if (state.matching.ignoreCase) notes.push("Capital letters were ignored.");
    state.sides.forEach(({ facts }, i) => notes.push(...conversionNotes(facts).map((n) => `${i ? "New" : "Old"} file: ${n}`)));
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (total > written) notes.push(freeLimitNote(total - written));
    return {
      files: output,
      summary: {
        read: old.facts.rows + fresh.facts.rows, changed: counts[4][1], removed: counts[3][1], skipped: total - written, written, notes, counts,
      },
    };
  },
};

function differences(state: Pick<CompareState, "sides" | "compared" | "matching">, old: string[], fresh: string[]) {
  const normalize = normalizer(state.matching);
  const cells = state.compared.map((c) => ({ name: c.name, before: old[c.old] ?? "", after: fresh[c.new] ?? "" }));
  const [a, b] = state.sides.map((s) => s.facts.columns.length);
  cells.push({ name: EXTRA, before: extraOf(old, a), after: extraOf(fresh, b) });
  return cells.filter((c) => normalize(c.before) !== normalize(c.after));
}

async function findSamples(
  files: Blob[],
  state: Omit<CompareState, "samples">,
  ctx: Context,
  found: { changed: number; added: number; removed: number },
): Promise<ComparePreview> {
  const [old, fresh] = state.sides;
  const removed: ComparePreview["removed"] = [];
  const added: ComparePreview["added"] = [];
  const before = new Map<number, { line: number; cells: string[] }>();
  const most = { changed: Math.min(found.changed, 40), added: Math.min(found.added, 20), removed: Math.min(found.removed, 20) };
  const finished = () => before.size === most.changed && removed.length === most.removed;
  if (!finished())
    await eachRow(files[0], old.facts, phase(ctx, 0, 0.5), ({ cells, line }, row) => {
      if (old.status[row] === CHANGED && before.size < most.changed) before.set(row, { line, cells: cells.map(detach) });
      if (old.status[row] === ONLY_HERE && removed.length < most.removed) removed.push({ line, cells: cells.map(detach) });
      return !finished();
    });
  const changed: CompareSample[] = [];
  const complete = () => changed.length === most.changed && added.length === most.added;
  if (!complete())
    await eachRow(files[1], fresh.facts, phase(ctx, 0.5, 1), ({ cells, line }, row) => {
      const mate = before.get(fresh.mate[row]);
      if (mate)
        changed.push({
          oldLine: mate.line,
          newLine: line,
          key: detach(state.keys.map((c) => cells[c.new] ?? "").join(", ")),
          cells: differences(state, mate.cells, cells).map((c) => ({ ...c, after: detach(c.after) })),
        });
      if (fresh.status[row] === ONLY_HERE && added.length < most.added) added.push({ line, cells: cells.map(detach) });
      return !complete();
    });
  return { changed, added, removed };
}
