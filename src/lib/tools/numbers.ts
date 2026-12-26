import { readSample } from "../csv/read";
import { csvRow, detach, isFormulaLike, TextBlob } from "../csv/write";
import { baseName, plural } from "../format";
import { columnName, conversionNotes, eachRow, formulaNotes, freeLimitNote, rowWriter, scan } from "./shared";
import type { FileFacts, Tool } from "./types";

/** The character before the decimals. */
export type Mark = "dot" | "comma";

export interface NumbersOptions {
  /** For each column with unclear numbers: which character marks its decimals. Missing means not decided yet. */
  marks: Record<number, Mark | "leave">;
  /** The decimal mark to write. */
  style: Mark;
  percent: "keep" | "strip" | "divide";
  /** "column" puts what was next to the number, such as USD, in a new column. */
  currency: "remove" | "column";
  exact: boolean;
}

/** One reading of a cell. */
export type NumberReading =
  | {
      kind: "number" | "unclear";
      negative: boolean;
      /** Digits before the decimals. For an unclear number: before its only separator. */
      whole: string;
      fraction: string;
      /** What marks the decimals, when this number shows it. For an unclear number: the separator it has. */
      mark: Mark | null;
      currency: string;
      percent: boolean;
      form: string;
    }
  | { kind: "unreadable"; form: "unreadable" };

export interface NumberColumn {
  index: number;
  filled: number;
  /** Ways of writing numbers in use, most common first. */
  forms: { form: string; example: string; rows: number }[];
  unclear: number;
  /** Numbers that can only have a dot, or only a comma, before their decimals. */
  dot: number;
  comma: number;
  percent: number;
  currencies: string[];
  /** Some numbers have a currency or percent sign and others don't. */
  uneven: boolean;
  unreadable: number;
}

export interface NumbersReport {
  facts: FileFacts;
  columns: NumberColumn[];
  problemRows: number;
  formulaRows: number;
}

export interface NumberSample {
  line: number;
  column: number;
  before: string;
  after: string;
  status: "changed" | "same" | "left" | "undecided";
  why: string;
}

export interface NumbersPreview {
  samples: NumberSample[];
  undecided: number[];
  /** Columns that get another one for their currency, and what it's called. */
  added: { index: number; name: string }[];
  blocked: string | null;
}

interface NumbersState {
  facts: FileFacts;
  eol: string;
  columns: NumberColumn[];
  samples: { line: number; column: number; value: string }[];
}

const UNREADABLE: NumberReading = { kind: "unreadable", form: "unreadable" };
const CODES = "USD|EUR|GBP|JPY|CNY|INR|CHF|CAD|AUD|NZD|SEK|NOK|DKK|PLN|CZK|HUF|RON|BGN|TRY|ILS|ZAR|BRL|MXN|ARS|CLP|COP|PEN|SGD|HKD|TWD|KRW|THB|IDR|MYR|PHP|VND|AED|SAR|EGP|NGN|KES|UAH|RUB|ISK";
/** Written next to an amount: a sign, a three-letter code, or a short local name. */
const CURRENCY = String.raw`(?:(?:US|CA|C|A|AU|NZ|HK|S|MX|R)?\$|\p{Sc}|${CODES}|kr\.?|zł|Kč|Ft|lei|лв\.?|руб\.?|Fr\.?|Rs\.?)`;
const LEAD = new RegExp(String.raw`^(${CURRENCY})\s*`, "iu");
const TRAIL = new RegExp(String.raw`\s*(${CURRENCY})$`, "iu");
/** Spaces of any width, and the apostrophes used in Switzerland. */
const GAP = /[\s\u00a0\u2007\u2009\u202f'’]/;
const GROUPED = /^\d{1,3}(?:([\s\u00a0\u2007\u2009\u202f'’])\d{3})(?:\1\d{3})*$/;
const PLAIN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function readNumber(value: string): NumberReading {
  let text = value.trim();
  // Longer than any amount, or without a digit: not worth taking apart.
  if (text.length > 60 || !/\d/.test(text)) return UNREADABLE;
  if (PLAIN.test(text)) {
    const [whole, fraction = ""] = text.replace("-", "").split(".");
    // 1.234 is 1,234 in half of the world.
    const unclear = fraction.length === 3 && whole.length <= 3 && whole !== "0";
    return { kind: unclear ? "unclear" : "number", negative: text[0] === "-", whole, fraction, mark: fraction ? "dot" : null, currency: "", percent: false, form: unclear ? "1.234" : fraction ? "0.0" : "0" };
  }

  let negative = false;
  let signs = 0;
  let currency = "";
  let percent = false;
  const wrapped = /^\((.*)\)$/s.exec(text);
  if (wrapped) {
    [negative, signs, text] = [true, 1, wrapped[1].trim()];
  }
  // Signs and currencies come in any order: -$5, $-5, 5- €.
  for (let turn = 0; turn < 6; turn++) {
    const minus = /^[-−–]\s*|\s*[-−–]$/.exec(text);
    if (minus) {
      if (signs++) return UNREADABLE;
      negative = true;
      text = minus.index === 0 ? text.slice(minus[0].length) : text.slice(0, minus.index);
      continue;
    }
    // "+1 555 123" is a phone number, so a plus only counts right before the whole number.
    if (/^\+\d[\d.,]*$/.test(text)) {
      if (signs++) return UNREADABLE;
      text = text.slice(1);
      continue;
    }
    if (!percent && text.endsWith("%")) {
      percent = true;
      text = text.slice(0, -1).trimEnd();
      continue;
    }
    const found = currency ? null : (LEAD.exec(text) ?? TRAIL.exec(text));
    if (!found) break;
    currency = found[1];
    text = found.index === 0 ? text.slice(found[0].length) : text.slice(0, found.index);
  }

  const done = (kind: "number" | "unclear", whole: string, fraction: string, mark: Mark | null, group: string): NumberReading => {
    if (whole.length > 1 && whole[0] === "0") return UNREADABLE; // A code, not an amount.
    const form = [wrapped ? "()" : "", currency, group, mark ?? "", kind === "unclear" ? "?" : "", percent ? "%" : ""].join("|");
    return { kind, negative, whole: whole || "0", fraction, mark, currency, percent, form };
  };

  // Spaces and apostrophes only ever separate thousands.
  let gap = "";
  const gapped = /^([^.,]*)(?:([.,])(\d*))?$/.exec(text);
  if (gapped && GAP.test(gapped[1])) {
    const match = GROUPED.exec(gapped[1]);
    if (!match) return UNREADABLE;
    gap = match[1];
    const mark = gapped[2] === "," ? "comma" : gapped[2] === "." ? "dot" : null;
    return done("number", gapped[1].replaceAll(gap, ""), gapped[3] ?? "", mark, "gap");
  }
  if (!/^[\d.,]+$/.test(text)) return UNREADABLE;
  const marks = text.replace(/\d/g, "");
  if (!marks) return done("number", text, "", null, "");
  const last = marks.at(-1)!;
  const mark: Mark = last === "." ? "dot" : "comma";
  const other: Mark = mark === "dot" ? "comma" : "dot";
  const thousands = (whole: string, separator: string) =>
    (separator === "," ? /^\d{1,3}(?:,\d{3})+$|^\d{1,2}(?:,\d{2})+,\d{3}$/ : /^\d{1,3}(?:\.\d{3})+$/).test(whole);
  const at = text.lastIndexOf(last);
  const [before, after] = [text.slice(0, at), text.slice(at + 1)];
  if (new Set(marks).size === 2) {
    const separator = last === "." ? "," : ".";
    if (before.includes(last) || !thousands(before, separator)) return UNREADABLE;
    return done("number", before.replaceAll(separator, ""), after, mark, "group");
  }
  if (marks.length > 1) return thousands(text, last) ? done("number", text.replaceAll(last, ""), "", other, "group") : UNREADABLE;
  if (after.length === 3 && before.length >= 1 && before.length <= 3 && before[0] !== "0") return done("unclear", before, after, mark, "");
  return before || after ? done("number", before, after, mark, "") : UNREADABLE;
}

/** Which mark a column uses, when its clear numbers agree. */
export const provenMark = (c: NumberColumn): Mark | null => (c.dot && !c.comma ? "dot" : c.comma && !c.dot ? "comma" : null);

/** Answers that the file itself gives. Columns without proof are left out, so the visitor is asked. */
export function provenMarks(columns: NumberColumn[]): NumbersOptions["marks"] {
  return Object.fromEntries(columns.flatMap((c) => (c.unclear && provenMark(c) ? [[c.index, provenMark(c)!]] : [])));
}

/** True when a column really uses more than one way of writing numbers. */
export const mixesNumbers = (c: NumberColumn) => (c.dot > 0 && c.comma > 0) || c.currencies.length > 1 || c.uneven;

/** Moves the decimal point two places, on the digits themselves so nothing is rounded. */
function hundredth(whole: string, fraction: string): [string, string] {
  const digits = whole.padStart(3, "0");
  return [digits.slice(0, -2).replace(/^0+(?=\d)/, ""), digits.slice(-2) + fraction];
}

function convert(value: string, column: number, options: NumbersOptions): Omit<NumberSample, "line" | "column" | "before"> & { currency: string } {
  const left = (why: string, status: NumberSample["status"] = "left") => ({ after: value, status, why, currency: "" });
  const reading = readNumber(value);
  if (reading.kind === "unreadable") return left("Not a number we can read");
  let { whole, fraction } = reading;
  let why = "";
  if (reading.kind === "unclear") {
    const mark = options.marks[column];
    if (!mark) return left("Thousands or decimals?", "undecided");
    if (mark === "leave") return left("Left as it is");
    if (mark !== reading.mark) [whole, fraction] = [whole + fraction, ""];
    why = mark === reading.mark ? "Read as decimals" : "Read as thousands";
  }
  let sign = "";
  if (reading.percent) {
    if (options.percent === "divide") [whole, fraction] = hundredth(whole, fraction);
    else if (options.percent === "keep") sign = "%";
  }
  const zero = !/[1-9]/.test(whole + fraction);
  const after = `${reading.negative && !zero ? "-" : ""}${whole}${fraction && (options.style === "dot" ? "." : ",")}${fraction}${sign}`;
  return { after, status: after === value ? "same" : "changed", why, currency: reading.currency };
}

/** Numbers in these columns are names for something, so commas and zeros in them aren't a mistake. */
const looksCoded = (name: string) =>
  /^\s*(invoice|order|customer|reference|ref)\s*$/i.test(name) ||
  /(^|[^a-z])(id|sku|code|zip|postal|postcode|plz|phone|telephone|tel|mobile|fax|account|number|no|nr|upc|ean|gtin|isbn|ssn|iban|vat|year|version|ip|date|time)s?([^a-z]|$)/i.test(name.replace(/([a-z])([A-Z])/g, "$1 $2"));

/** Columns where at least half the filled cells near the top read as numbers. */
function findNumberColumns(header: string[], rows: string[][]): number[] {
  return header.flatMap((name, i) => {
    const filled = rows.map((r) => r[i] ?? "").filter((v) => v.trim());
    const numbers = filled.filter((v) => readNumber(v).kind !== "unreadable");
    return filled.length && numbers.length >= filled.length / 2 && !looksCoded(name) ? [i] : [];
  });
}

const addedColumns = (facts: FileFacts, columns: NumberColumn[], { currency }: NumbersOptions) => {
  if (currency !== "column") return [];
  const used = new Set(facts.columns.map((name) => name.trim().toLowerCase()));
  return columns.filter((c) => c.currencies.length).map(({ index }) => {
    const base = `${columnName(facts.columns, index)}_currency`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}`;
    used.add(name.toLowerCase());
    return { index, name };
  });
};

export const numbers: Tool<NumbersState, NumbersReport, NumbersOptions, NumbersPreview> = {
  async analyze(blob, read, ctx) {
    let columns: NumberColumn[] = [];
    const forms = new Map<number, Map<string, { example: string; rows: number }>>();
    const signs = new Map<number, { currency: Map<string, number>; plain: number }>();
    const samples: NumbersState["samples"] = [];
    const taken = new Map<string, number>();
    let formulaRows = 0;
    let problemRows = 0;

    const { facts, eol } = await scan(
      blob, read, ctx,
      ({ cells, line }) => {
        if (cells.some(isFormulaLike)) formulaRows++;
        let problem = false;
        for (const column of columns) {
          const value = cells[column.index] ?? "";
          if (!value.trim()) continue;
          const reading = readNumber(value);
          const { kind, form } = reading;
          column.filled++;
          if (kind === "unreadable") column.unreadable++;
          else {
            if (kind === "unclear") column.unclear++;
            else if (reading.mark) column[reading.mark]++;
            if (reading.percent) column.percent++;
            const sign = signs.get(column.index)!;
            if (reading.currency) sign.currency.set(detach(reading.currency), (sign.currency.get(reading.currency) ?? 0) + 1);
            else if (/[1-9]/.test(value)) sign.plain++;
            if (!PLAIN.test(value)) problem = true;
          }
          const counts = forms.get(column.index)!;
          const tally = counts.get(form);
          if (tally) tally.rows++;
          else counts.set(form, { example: detach(value.trim().slice(0, 60)), rows: 1 });
          const slot = `${column.index}/${form}`;
          const already = taken.get(slot) ?? 0;
          if (already < 4) {
            taken.set(slot, already + 1);
            samples.push({ line, column: column.index, value: detach(value) });
          }
        }
        if (problem) problemRows++;
      },
      async (header, plan) => {
        const chosen = read.columns ?? findNumberColumns(header, (await readSample(blob, plan)).slice(1).map((r) => r.cells));
        columns = chosen.filter((i) => i < header.length).sort((a, b) => a - b).map((index) => {
          forms.set(index, new Map());
          signs.set(index, { currency: new Map(), plain: 0 });
          return { index, filled: 0, forms: [], unclear: 0, dot: 0, comma: 0, percent: 0, currencies: [], uneven: false, unreadable: 0 };
        });
      },
    );
    for (const column of columns) {
      const { currency, plain } = signs.get(column.index)!;
      column.forms = [...forms.get(column.index)!].map(([form, tally]) => ({ form, ...tally })).sort((a, b) => b.rows - a.rows);
      column.currencies = [...currency].sort((a, b) => b[1] - a[1]).map(([name]) => name);
      const read = column.filled - column.unreadable;
      column.uneven = (currency.size > 0 && plain > 0) || (column.percent > 0 && column.percent < read);
    }
    return { state: { facts, eol, columns, samples: samples.slice(0, 400) }, report: { facts, columns, problemRows, formulaRows } };
  },

  preview({ facts, columns, samples }, options) {
    const undecided = columns.filter((c) => c.unclear && !options.marks[c.index]).map((c) => c.index);
    return {
      samples: samples.map(({ line, column, value }) => {
        const { after, status, why } = convert(value, column, options);
        return { line, column, before: value, after, status, why };
      }),
      undecided,
      added: addedColumns(facts, columns, options),
      blocked: !columns.length
        ? "Choose which column holds numbers first."
        : undecided.length
          ? `Choose how to read numbers such as 1,234 in ${undecided.map((i) => columnName(facts.columns, i)).join(" and ")} first. You can also leave them as they are.`
          : null,
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol, columns } = state;
    const writer = rowWriter(facts.delimiter, options.exact);
    const out = new TextBlob(facts.hasBom);
    const added = addedColumns(facts, columns, options);
    const width = facts.columns.length;
    out.write(writer.row([...facts.columns, ...added.map((a) => a.name)]) + eol);
    writer.formulas = 0;
    let changed = 0;
    let numbersChanged = 0;
    const left = new Map<string, number>();
    await eachRow(blob, facts, ctx, ({ cells, raw }) => {
      if (out.rows >= maxRows) return false;
      let next: string[] | null = null;
      const found = new Map<number, string>();
      for (const { index } of columns) {
        const value = cells[index] ?? "";
        if (!value.trim()) continue;
        const { after, status, why, currency } = convert(value, index, options);
        if (currency) found.set(index, currency);
        if (status === "changed") {
          (next ??= [...cells])[index] = after;
          numbersChanged++;
        } else if (status !== "same") left.set(why, (left.get(why) ?? 0) + 1);
      }
      const before = writer.formulas;
      if (next) changed++;
      if (added.length) {
        const row = next ?? cells;
        next = [...Array.from({ length: width }, (_, i) => row[i] ?? ""), ...added.map((a) => found.get(a.index) ?? ""), ...row.slice(width)];
      }
      out.write(writer.row(next ?? cells, next ? csvRow(next, facts.delimiter) : raw) + eol);
      out.rows++;
      if (!next && writer.formulas > before) changed++;
    });
    const notes = conversionNotes(facts);
    notes.push(`${plural(numbersChanged, "number")} rewritten, with a ${options.style === "dot" ? "dot" : "comma"} before the decimals and nothing between thousands.`);
    for (const { index, unclear, percent, currencies } of columns) {
      const name = columnName(facts.columns, index);
      const mark = options.marks[index];
      if (unclear && (mark === "dot" || mark === "comma")) notes.push(`In “${name}”, a ${mark} was read as the start of the decimals.`);
      if (currencies.length)
        notes.push(options.currency === "column"
          ? `The currency of “${name}” is now in “${added.find((a) => a.index === index)!.name}”.`
          : `Currency signs were removed from “${name}”: ${currencies.slice(0, 6).join(", ")}${currencies.length > 6 ? ", and more" : ""}.`);
      if (percent && options.percent !== "keep") notes.push(options.percent === "divide" ? `Percentages in “${name}” were divided by 100.` : `Percent signs were removed from “${name}”.`);
    }
    for (const [why, count] of left) notes.push(`${plural(count, "value")} left unchanged: ${why.charAt(0).toLowerCase()}${why.slice(1).replace(/\?$/, " unknown")}.`);
    if (facts.mixedLineEndings) notes.push("Mixed line endings were made the same throughout.");
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (out.rows < facts.rows) notes.push(freeLimitNote(facts.rows - out.rows));
    return {
      files: [{ name: `${baseName(fileName)}-numbers-fixed.csv`, blob: out.finish(), rows: out.rows }],
      summary: { read: facts.rows, changed, removed: 0, skipped: facts.rows - out.rows, written: out.rows, notes },
    };
  },
};
