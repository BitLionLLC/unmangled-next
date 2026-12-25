import { baseName, plural } from "../format";
import { readSample } from "../csv/read";
import { csvRow, detach, isFormulaLike, TextBlob } from "../csv/write";
import { conversionNotes, eachRow, formulaNotes, freeLimitNote, rowWriter, scan } from "./shared";
import type { FileFacts, Tool } from "./types";

export type DateStyle = "iso" | "dmy" | "mdy" | "long";

export interface DatesOptions {
  style: DateStyle;
  /** For each column with unclear dates: how to read them. Missing means not decided yet. */
  order: Record<number, "dmy" | "mdy" | "leave">;
  /** "50": 00 to 49 are 20xx and 50 to 99 are 19xx. "2000": all 20xx. */
  shortYears: "50" | "2000" | "leave";
  serials: "leave" | "convert";
  exact: boolean;
}

/** One reading of a cell. */
export type Reading =
  | { kind: "date"; form: string; year: number; month: number; day: number; shortYear: boolean; time: string }
  | { kind: "unclear"; form: string; year: number; a: number; b: number; shortYear: boolean; time: string }
  | { kind: "serial"; form: string; year: number; month: number; day: number }
  | { kind: "unreadable"; form: string };

export interface DateColumn {
  index: number;
  filled: number;
  /** Formats in use, most common first. */
  forms: { form: string; example: string; rows: number }[];
  unclear: number;
  /** Clear dates that prove an order, such as 25/12/2026. */
  dayFirst: number;
  monthFirst: number;
  shortYears: number;
  serials: number;
  unreadable: number;
}

export interface DatesReport {
  facts: FileFacts;
  columns: DateColumn[];
  problemRows: number;
  formulaRows: number;
}

export interface DateSample {
  line: number;
  column: number;
  before: string;
  after: string;
  status: "changed" | "same" | "left" | "undecided";
  why: string;
}

export interface DatesPreview {
  samples: DateSample[];
  /** Columns still waiting for an answer. */
  undecided: number[];
}

interface DatesState {
  facts: FileFacts;
  eol: string;
  columns: DateColumn[];
  samples: { line: number; column: number; value: string }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthOf = (name: string) => {
  const n = name.toLowerCase().replace(/\.$/, "");
  if (n === "sept") return 9;
  return FULL.findIndex((full) => full === n || (n.length === 3 && full.startsWith(n))) + 1;
};
const TIME = String.raw`((?:T|,? +)\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?: ?[AaPp]\.?[Mm]\.?)?(?: ?(?:Z|UTC|GMT|[+-]\d{2}:?\d{2}))?)?`;
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})${TIME}$`);
const NUMBERS = new RegExp(String.raw`^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})${TIME}$`);
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? +/i;
const DAY_NAME = new RegExp(String.raw`^(\d{1,2})(?:st|nd|rd|th)?([-/ ]| of |\. ?) ?([A-Za-z]{3,9}\.?)[-/ ,]+(\d{4}|\d{2})${TIME}$`);
const NAME_DAY = new RegExp(String.raw`^([A-Za-z]{3,9}\.?)[- ](\d{1,2})(?:st|nd|rd|th)?,?[- ]+(\d{4}|\d{2})${TIME}$`);

const exists = (year: number, month: number, day: number) =>
  month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year === 0 ? 2000 : year, month, 0)).getUTCDate();

export function readDate(value: string): Reading {
  const text = value.trim();
  const unreadable: Reading = { kind: "unreadable", form: "unreadable" };
  const date = (form: string, year: string, month: number, day: number, time = ""): Reading => {
    const shortYear = year.length === 2;
    if (!exists(shortYear ? 2000 + Number(year) : Number(year), month, day)) return unreadable;
    return { kind: "date", form: form + (shortYear ? " yy" : ""), year: Number(year), month, day, shortYear, time };
  };
  let m = YEAR_FIRST.exec(text);
  if (m) return date(`y${m[2]}m${m[2]}d`, m[1], Number(m[3]), Number(m[4]), m[5]);
  m = NUMBERS.exec(text);
  if (m) {
    const [, first, mark, second, year, time = ""] = m;
    const [a, b] = [Number(first), Number(second)];
    if (a > 12) return date(`d${mark}m${mark}y`, year, b, a, time);
    if (b > 12) return date(`m${mark}d${mark}y`, year, a, b, time);
    if (a === b) return date(`n${mark}n${mark}y`, year, a, b, time);
    if (!a || !b) return unreadable;
    const shortYear = year.length === 2;
    return { kind: "unclear", form: `n${mark}n${mark}y${shortYear ? " yy" : ""}`, year: Number(year), a, b, shortYear, time };
  }
  m = /^((?:19|20)\d{2})(\d{2})(\d{2})$/.exec(text);
  if (m && exists(Number(m[1]), Number(m[2]), Number(m[3]))) return date("ymd", m[1], Number(m[2]), Number(m[3]));
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    // Excel counts days from 1900. Whole days only: a fraction would be a time of day.
    const serial = Number(text);
    if (serial < 10_000 || serial > 73_050 || !Number.isInteger(serial)) return unreadable;
    const day = new Date(Date.UTC(1899, 11, 30 + serial));
    return { kind: "serial", form: "serial", year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate() };
  }
  const plain = text.replace(WEEKDAY, "");
  m = DAY_NAME.exec(plain);
  if (m && monthOf(m[3])) return date("d month y", m[4], monthOf(m[3]), Number(m[1]), m[5]);
  m = NAME_DAY.exec(plain);
  if (m && monthOf(m[1])) return date("month d y", m[3], monthOf(m[1]), Number(m[2]), m[4]);
  return unreadable;
}

const two = (n: number) => String(n).padStart(2, "0");
export function writeDate(style: DateStyle, year: number, month: number, day: number): string {
  const y = String(year).padStart(4, "0");
  if (style === "iso") return `${y}-${two(month)}-${two(day)}`;
  if (style === "dmy") return `${two(day)}/${two(month)}/${y}`;
  if (style === "mdy") return `${two(month)}/${two(day)}/${y}`;
  return `${day} ${MONTHS[month - 1]} ${y}`;
}

function convert(value: string, column: number, options: DatesOptions): Omit<DateSample, "line" | "column" | "before"> {
  const left = (why: string, status: DateSample["status"] = "left") => ({ after: value, status, why });
  const reading = readDate(value);
  if (reading.kind === "unreadable") return left("Not a date we can read");
  if (reading.kind === "serial") {
    if (options.serials === "leave") return left("May be an Excel day number");
    return { after: writeDate(options.style, reading.year, reading.month, reading.day), status: "changed", why: "Excel day number" };
  }
  let { year } = reading;
  if (reading.shortYear) {
    if (options.shortYears === "leave") return left("Two-digit year");
    year += options.shortYears === "50" && year >= 50 ? 1900 : 2000;
  }
  let month: number;
  let day: number;
  let why = reading.shortYear ? `Year read as ${year}` : "";
  if (reading.kind === "unclear") {
    const order = options.order[column];
    if (!order) return left("Day or month first?", "undecided");
    if (order === "leave") return left("Left as it is");
    [day, month] = order === "dmy" ? [reading.a, reading.b] : [reading.b, reading.a];
    why = [order === "dmy" ? "Read as day first" : "Read as month first", why.replace("Year read", "year read")].filter(Boolean).join(", ");
  } else ({ month, day } = reading);
  if (!exists(year, month, day)) return left("Not a real date in that year");
  const after = writeDate(options.style, year, month, day) + reading.time;
  return { after, status: after === value ? "same" : "changed", why };
}

const looksDated = (name: string) => /date|datum|fecha|day|created|updated|modified|birth|dob|joined|expir|start|end|due|_at$/i.test(name);

/** Columns where at least half the filled cells near the top read as dates. */
function findDateColumns(header: string[], rows: string[][]): number[] {
  return header.flatMap((name, i) => {
    const filled = rows.map((r) => r[i] ?? "").filter((v) => v.trim());
    const dates = filled.filter((v) => {
      const { kind, form } = readDate(v);
      // Plain numbers count only when the heading suggests dates.
      return kind !== "unreadable" && (looksDated(name) || (kind !== "serial" && form !== "ymd"));
    });
    return filled.length && dates.length >= filled.length / 2 ? [i] : [];
  });
}

export const dates: Tool<DatesState, DatesReport, DatesOptions, DatesPreview> = {
  async analyze(blob, read, ctx) {
    let columns: DateColumn[] = [];
    const forms = new Map<number, Map<string, { example: string; rows: number }>>();
    /** How many rows share each combination of formats across the date columns. */
    const combinations = new Map<string, number>();
    const samples: DatesState["samples"] = [];
    const taken = new Map<string, number>();
    let formulaRows = 0;

    const { facts, eol } = await scan(
      blob, read, ctx,
      ({ cells, line }) => {
        if (cells.some(isFormulaLike)) formulaRows++;
        const signature: string[] = [];
        for (const column of columns) {
          const value = cells[column.index] ?? "";
          if (!value.trim()) {
            signature.push("");
            continue;
          }
          const reading = readDate(value);
          const { kind, form } = reading;
          column.filled++;
          if (kind === "unclear") column.unclear++;
          else if (kind === "serial") column.serials++;
          else if (kind === "unreadable") column.unreadable++;
          else if (form.startsWith("d") && !form.startsWith("d month")) column.dayFirst++;
          else if (/^m\W/.test(form)) column.monthFirst++;
          if ("shortYear" in reading && reading.shortYear) column.shortYears++;
          const counts = forms.get(column.index)!;
          const tally = counts.get(form);
          if (tally) tally.rows++;
          else counts.set(form, { example: detach(value.trim().slice(0, 60)), rows: 1 });
          const slot = `${column.index}/${form}`;
          const already = taken.get(slot) ?? 0;
          if (already < 5) {
            taken.set(slot, already + 1);
            samples.push({ line, column: column.index, value: detach(value) });
          }
          signature.push(kind === "date" ? form : `!${kind}`);
        }
        const key = signature.join("|");
        combinations.set(key, (combinations.get(key) ?? 0) + 1);
      },
      async (header, plan) => {
        const chosen = read.columns ?? findDateColumns(header, (await readSample(blob, plan)).slice(1).map((r) => r.cells));
        columns = chosen.filter((i) => i < header.length).sort((a, b) => a - b).map((index) => {
          forms.set(index, new Map());
          return { index, filled: 0, forms: [], unclear: 0, dayFirst: 0, monthFirst: 0, shortYears: 0, serials: 0, unreadable: 0 };
        });
      },
    );
    for (const column of columns)
      column.forms = [...forms.get(column.index)!].map(([form, tally]) => ({ form, ...tally })).sort((a, b) => b.rows - a.rows);
    // A row has a problem when a date is unclear, unreadable, or unlike the rest of its column.
    const usual = columns.map((c) => c.forms.find((f) => !["unreadable", "serial"].includes(f.form) && !f.form.startsWith("n"))?.form);
    let problemRows = 0;
    for (const [key, rows] of combinations)
      if (key.split("|").some((form, i) => form && (form.startsWith("!") || (form !== usual[i] && !form.startsWith("n"))))) problemRows += rows;
    return { state: { facts, eol, columns, samples }, report: { facts, columns, problemRows, formulaRows } };
  },

  preview(state, options) {
    return {
      samples: state.samples.map(({ line, column, value }) => ({ line, column, before: value, ...convert(value, column, options) })),
      undecided: state.columns.filter((c) => c.unclear && !options.order[c.index]).map((c) => c.index),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol, columns } = state;
    const writer = rowWriter(facts.delimiter, options.exact);
    const out = new TextBlob(facts.hasBom);
    out.write(writer.row(facts.columns) + eol);
    writer.formulas = 0;
    let changed = 0;
    let datesChanged = 0;
    const left = new Map<string, number>();
    await eachRow(blob, facts, ctx, ({ cells, raw }) => {
      if (out.rows >= maxRows) return false;
      let next: string[] | null = null;
      for (const { index } of columns) {
        const value = cells[index] ?? "";
        if (!value.trim()) continue;
        const { after, status, why } = convert(value, index, options);
        if (status === "changed") {
          (next ??= [...cells])[index] = after;
          datesChanged++;
        } else if (status !== "same") left.set(why, (left.get(why) ?? 0) + 1);
      }
      const before = writer.formulas;
      out.write(writer.row(next ?? cells, next ? csvRow(next, facts.delimiter) : raw) + eol);
      out.rows++;
      if (next || writer.formulas > before) changed++;
    });
    const notes = conversionNotes(facts);
    notes.push(`${plural(datesChanged, "date")} rewritten.`);
    for (const { index } of columns) {
      const order = options.order[index];
      if (order === "dmy" || order === "mdy") notes.push(`Unclear dates in “${facts.columns[index]}” were read as ${order === "dmy" ? "day" : "month"} first, as you chose.`);
    }
    for (const [why, count] of left) notes.push(`${plural(count, "value")} left unchanged: ${why.charAt(0).toLowerCase()}${why.slice(1).replace(/\?$/, " unknown")}.`);
    if (facts.mixedLineEndings) notes.push("Mixed line endings were made the same throughout.");
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (out.rows < facts.rows) notes.push(freeLimitNote(facts.rows - out.rows));
    return {
      files: [{ name: `${baseName(fileName)}-dates-fixed.csv`, blob: out.finish(), rows: out.rows }],
      summary: { read: facts.rows, changed, removed: 0, skipped: facts.rows - out.rows, written: out.rows, notes },
    };
  },
};
