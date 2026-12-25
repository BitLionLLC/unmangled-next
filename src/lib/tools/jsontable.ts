import { lineFinder, pauser, readDocument } from "../document";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { JsonObject, type JsonValue, LongNumber, readLoose } from "../json/loose";
import { type TableCell, type TableOptions, workbookBlocked, writeTables, type Table } from "./tables";
import type { DocumentFacts, Tool } from "./types";

export interface ListInfo {
  path: string;
  /** Items over the whole file. */
  items: number;
  /** Holds objects, rather than plain values such as tags. */
  objects: boolean;
}

export interface JsonTableReport {
  facts: DocumentFacts;
  /** Places the records could be. The first is the best guess. "" is the whole file. */
  sources: { path: string; records: number }[];
  /** Lists inside the records, for each source. */
  lists: ListInfo[][];
  repeatedKeys: number;
}

export interface JsonTableOptions extends TableOptions {
  source: string;
  lists: "cell" | "rows" | "sheets";
  /** With "rows": the list that gets one row for each item. */
  expand: string;
}

export interface TableView {
  name: string;
  columns: string[];
  rows: string[][];
  total: number;
}

export interface JsonTablePreview {
  tables: TableView[];
  before: string;
  rows: number;
  blocked: string | null;
}

interface JsonTableState {
  root: JsonValue;
  shapes: Map<string, Sheet[]>;
}

const SEP = "\u0000";
export const readable = (path: string) => path.split(SEP).join(".");
const join = (path: string, key: string) => (path ? path + SEP + key : key);

interface Sheet {
  path: string;
  columns: Map<string, number>;
  rows: number;
}

const isObject = (v: JsonValue | undefined): v is JsonObject => v instanceof JsonObject;

function compact(value: JsonValue): string {
  if (value instanceof LongNumber) return value.raw;
  if (isObject(value)) return `{${value.keys.map((k, i) => `${JSON.stringify(k)}:${compact(value.values[i])}`).join(",")}}`;
  if (Array.isArray(value)) return `[${value.map(compact).join(",")}]`;
  return JSON.stringify(value);
}

function toCell(value: JsonValue): TableCell {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") return { number: String(value) };
  if (value instanceof LongNumber) return { number: value.raw };
  if (Array.isArray(value)) {
    if (!value.length) return null;
    return value.some((v) => isObject(v) || Array.isArray(v)) ? compact(value) : value.map((v) => (v === null ? "" : v instanceof LongNumber ? v.raw : String(v))).join(", ");
  }
  return value.keys.length ? compact(value) : null;
}

/** Follows object keys to a list or value. Null when some step is missing. */
function find(root: JsonValue, path: string): JsonValue | undefined {
  let value: JsonValue | undefined = root;
  for (const key of path ? path.split(SEP) : []) {
    if (!isObject(value)) return undefined;
    value = value.values[value.keys.lastIndexOf(key)];
  }
  return value;
}

const recordsAt = (root: JsonValue, path: string): JsonValue[] => {
  const value = find(root, path);
  return Array.isArray(value) ? value : value === undefined ? [] : [value];
};

/** Turns records into rows. The same walk counts, previews, and exports, so they can't disagree. */
class Walker {
  sheets: Sheet[] = [];
  constructor(private options: Pick<JsonTableOptions, "lists" | "expand">, private emit: (sheet: number, row: TableCell[]) => void) {
    this.sheet("");
  }

  private sheet(path: string) {
    let index = this.sheets.findIndex((s) => s.path === path);
    if (index < 0) {
      index = this.sheets.push({ path, columns: new Map(), rows: 0 }) - 1;
      if (this.options.lists === "sheets") {
        if (index) this.sheets[index].columns.set("\u0001parent", 0);
        this.sheets[index].columns.set("\u0001row", this.sheets[index].columns.size);
      }
    }
    return index;
  }

  private set(sheet: Sheet, row: TableCell[], path: string, value: TableCell) {
    let column = sheet.columns.get(path);
    if (column === undefined) sheet.columns.set(path, (column = sheet.columns.size));
    row[column] = value;
  }

  record(value: JsonValue) {
    this.rowsFor(0, "", value, null);
  }

  /** One record, or one item of a list with a sheet of its own. */
  private rowsFor(index: number, base: string, value: JsonValue, parent: number | null) {
    const sheet = this.sheets[index];
    const row: TableCell[] = [];
    const lists: { path: string; items: JsonValue[] }[] = [];
    if (this.options.lists === "sheets") {
      if (parent !== null) row[0] = { number: String(parent) };
      row[parent === null ? 0 : 1] = { number: String(sheet.rows + 1) };
    }
    this.flatten(sheet, row, base, value, lists);
    if (this.options.lists === "sheets") {
      const mine = ++sheet.rows;
      this.emit(index, row);
      for (const { path, items } of lists) {
        const child = this.sheet(path);
        for (const item of items) this.rowsFor(child, path, item, mine);
      }
      return;
    }
    this.expand(sheet, row, lists);
  }

  private expand(sheet: Sheet, row: TableCell[], lists: { path: string; items: JsonValue[] }[]) {
    const [list] = lists;
    if (!list?.items.length) {
      sheet.rows++;
      return this.emit(0, row);
    }
    for (const item of list.items) {
      const copy = row.slice();
      const inner: typeof lists = [];
      this.flatten(sheet, copy, list.path, item, inner);
      this.expand(sheet, copy, inner);
    }
  }

  private flatten(sheet: Sheet, row: TableCell[], path: string, value: JsonValue, lists: { path: string; items: JsonValue[] }[]) {
    if (isObject(value) && value.keys.length) {
      value.keys.forEach((key, i) => {
        const at = join(path, key);
        const inner = value.values[i];
        if (Array.isArray(inner) && this.opens(at, inner)) lists.push({ path: at, items: inner });
        else if (isObject(inner)) this.flatten(sheet, row, at, inner, lists);
        else this.set(sheet, row, at, toCell(inner));
      });
    } else if (Array.isArray(value) && path === "") value.forEach((v, i) => this.set(sheet, row, String(i + 1), toCell(v)));
    else if (isObject(value)) {
      if (path) this.set(sheet, row, path, null);
    } else this.set(sheet, row, path || "value", toCell(value));
  }

  private opens(path: string, items: JsonValue[]) {
    if (this.options.lists === "sheets") return items.length > 0;
    return this.options.lists === "rows" && (this.options.expand === path || this.options.expand.startsWith(path + SEP));
  }
}

const shapeKey = (o: JsonTableOptions) => JSON.stringify([o.source, o.lists, o.lists === "rows" && o.expand]);

/** Counts rows and columns over the whole file once for each way of laying it out. */
function shape(state: JsonTableState, options: JsonTableOptions): Sheet[] {
  const key = shapeKey(options);
  let sheets = state.shapes.get(key);
  if (!sheets) {
    const walker = new Walker(options, () => {});
    for (const record of recordsAt(state.root, options.source)) walker.record(record);
    sheets = walker.sheets;
    if (state.shapes.size > 8) state.shapes.clear();
    state.shapes.set(key, sheets);
  }
  return sheets;
}

/** Column headings people can read, with no two the same. */
export function headings(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    for (let n = 2; used.has(candidate); n++) candidate = `${name} (${n})`;
    used.add(candidate);
    return candidate;
  });
}

const tableOf = (sheet: Sheet): Table => ({
  name: readable(sheet.path) || "Records",
  header: headings([...sheet.columns.keys()].map((path) => (path === "\u0001parent" ? "Parent row" : path === "\u0001row" ? "Row" : sheet.path && path.startsWith(sheet.path + SEP) ? readable(path.slice(sheet.path.length + 1)) : readable(path)))),
  rows: [],
});

/** Lists that can be reached without passing through another list. */
function findSources(root: JsonValue) {
  const found: { path: string; records: number; objects: boolean }[] = [];
  const visit = (value: JsonValue, path: string, depth: number) => {
    if (Array.isArray(value)) {
      if (value.length) found.push({ path, records: value.length, objects: value.some(isObject) });
    } else if (isObject(value) && depth < 12) value.keys.forEach((key, i) => found.length < 200 && visit(value.values[i], join(path, key), depth + 1));
  };
  visit(root, "", 0);
  found.sort((a, b) => Number(b.objects) - Number(a.objects) || b.records - a.records);
  const sources = found.filter((f) => f.objects || f.path === "").map(({ path, records }) => ({ path, records }));
  if (!Array.isArray(root)) sources.push({ path: "", records: 1 });
  return sources.slice(0, 50);
}

function findLists(records: JsonValue[]): ListInfo[] {
  const lists = new Map<string, ListInfo>();
  const visit = (value: JsonValue, path: string) => {
    if (Array.isArray(value)) {
      if (!value.length) return;
      if (path) {
        let info = lists.get(path);
        if (!info) lists.set(path, (info = { path, items: 0, objects: false }));
        info.items += value.length;
        info.objects ||= value.some(isObject);
        for (const item of value) if (isObject(item)) visit(item, path);
      }
    } else if (isObject(value)) value.keys.forEach((key, i) => visit(value.values[i], join(path, key)));
  };
  for (const record of records) if (isObject(record)) visit(record, "");
  return [...lists.values()].sort((a, b) => Number(b.objects) - Number(a.objects) || b.items - a.items).slice(0, 200);
}

/** The start of a value, spread over lines, for the "before" side. */
function peek(value: JsonValue, max = 1500): string {
  let out = "";
  const write = (v: JsonValue, indent: string) => {
    if (out.length > max) return;
    const inner = `${indent}  `;
    if (isObject(v) && v.keys.length) {
      out += "{";
      v.keys.forEach((key, i) => {
        if (out.length > max) return;
        out += `${i ? "," : ""}\n${inner}${JSON.stringify(key)}: `;
        write(v.values[i], inner);
      });
      out += `\n${indent}}`;
    } else if (Array.isArray(v) && v.some((x) => isObject(x) || Array.isArray(x))) {
      out += "[";
      v.forEach((x, i) => {
        if (out.length > max) return;
        out += `${i ? "," : ""}\n${inner}`;
        write(x, inner);
      });
      out += `\n${indent}]`;
    } else out += compact(v).slice(0, 300);
  };
  write(value, "");
  return out.length > max ? `${out.slice(0, max)}\n…` : out;
}

export const jsontable: Tool<JsonTableState, JsonTableReport, JsonTableOptions, JsonTablePreview> = {
  async analyze(blob, read, ctx) {
    const { text, encoding, encodingGuessed } = await readDocument(blob, read.encoding, ctx, "JSON");
    const { edits, values, repeatedKeys, stuck } = await readLoose(text, ctx);
    // One value on each line is a common export format, and nothing in it is broken.
    const broken = edits.find((e) => e.problem !== "lines");
    if (broken || stuck !== null) {
      const { line } = lineFinder(text)(broken?.start ?? stuck!);
      throw new UserError(`This isn't valid JSON. The first problem is on line ${line}. Repair it with “Fix invalid JSON” first, so you can check each change.`);
    }
    const root = values.length > 1 ? values : values[0];
    const sources = findSources(root);
    if (!isObject(root) && !Array.isArray(root)) throw new UserError("This JSON holds a single value, so there is nothing to put in a table.");
    if (!sources.length) throw new UserError("This JSON holds an empty list, so there is nothing to put in a table.");
    const lists = sources.map(({ path }) => findLists(recordsAt(root, path)));
    return {
      state: { root, shapes: new Map() },
      report: { facts: { bytes: blob.size, about: plural(sources[0].records, "record"), encoding, encodingGuessed }, sources, lists, repeatedKeys },
    };
  },

  preview(state, options) {
    const sheets = shape(state, options);
    const tables = sheets.map((s) => ({ ...tableOf(s), total: s.rows }));
    const shown: TableCell[][][] = sheets.map(() => []);
    const walker = new Walker(options, (sheet, row) => {
      // Sheets are met in the same order as in the full pass, so positions agree.
      if (shown[sheet] && shown[sheet].length < 25) shown[sheet].push(row);
    });
    const records = recordsAt(state.root, options.source);
    for (const record of records.slice(0, 25)) walker.record(record);
    const position = walker.sheets.map((s) => sheets.findIndex((full) => full.path === s.path));
    const text = (cell: TableCell) => (cell === null || cell === undefined ? "" : typeof cell === "object" ? cell.number : String(cell)).slice(0, 200);
    return {
      tables: tables.slice(0, 12).map(({ name, header, total }, i) => {
        const from = position.indexOf(i);
        const map = from < 0 ? [] : [...walker.sheets[from].columns.keys()].map((key) => sheets[i].columns.get(key)!);
        return {
          name,
          columns: header.slice(0, 60),
          total,
          rows: (from < 0 ? [] : shown[from]).map((row) => {
            const cells = header.slice(0, 60).map(() => "");
            row.forEach((cell, c) => map[c] < 60 && (cells[map[c]] = text(cell)));
            return cells;
          }),
        };
      }),
      before: records.length ? peek(records[0]) : "",
      rows: sheets.reduce((sum, s) => sum + s.rows, 0),
      blocked: options.format === "xlsx" ? workbookBlocked(sheets.map((s) => ({ rows: s.rows, columns: s.columns.size }))) : null,
    };
  },

  async run(_blob, state, { options, fileName, maxRows }, ctx) {
    const pause = pauser(ctx);
    const full = shape(state, options);
    const tables = full.map(tableOf);
    let written = 0;
    const walker: Walker = new Walker(options, (sheet, row) => {
      if (written >= maxRows) return;
      const target = full.findIndex((s) => s.path === walker.sheets[sheet].path);
      const keys = [...walker.sheets[sheet].columns.keys()];
      const cells: TableCell[] = [];
      row.forEach((cell, c) => (cells[full[target].columns.get(keys[c])!] = cell));
      tables[target].rows.push(cells);
      written++;
    });
    // With every column known from the start, positions only need looking up once.
    walker.sheets[0].columns = new Map(full[0].columns);
    const records = recordsAt(state.root, options.source);
    let read = 0;
    for (const record of records) {
      if (written >= maxRows) break;
      walker.record(record);
      read++;
      if ((read & 0xff) === 0) await pause();
    }
    const total = full.reduce((sum, s) => sum + s.rows, 0);
    const kept = tables.filter((t, i) => i === 0 || t.rows.length);
    const { files, notes } = await writeTables(kept, options, baseName(fileName), ctx);
    const left = total - written;
    return {
      files,
      summary: {
        read, changed: 0, removed: 0, skipped: left, written,
        counts: [["Records read", read], ["Rows written", written], ["Rows left out", left]],
        notes: [
          options.lists === "rows"
            ? `One row for each item in “${readable(options.expand)}”. The other values repeat on each of its rows.`
            : options.lists === "sheets"
              ? "Each list has its own table. “Parent row” gives the row it belongs to."
              : "Lists were kept together in one cell.",
          ...notes,
          ...(left ? [`${plural(left, "row")} not included because the free download stops at a set number of rows.`] : []),
        ],
      },
    };
  },
};
