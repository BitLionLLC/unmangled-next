import type { ToolId } from "@/config/tools";
import type { Delimiter } from "../csv/read";
import type { Encoding } from "../csv/source";
import { UserError } from "../errors";
import { baseName, formatCount } from "../format";
import type { BankOptions } from "../tools/bank";
import type { Base64Options, Base64Report } from "../tools/base64";
import type { ColumnsOptions } from "../tools/columns";
import type { DatesOptions, DatesReport } from "../tools/dates";
import type { DuplicatesOptions } from "../tools/duplicates";
import type { EdiOptions } from "../tools/edi";
import type { EncodingOptions } from "../tools/encoding";
import type { JsonOptions } from "../tools/json";
import { type JsonTableOptions, type JsonTableReport, readable } from "../tools/jsontable";
import { type MaskAction, type MaskOptions, type MaskReport, suggestedAction } from "../tools/mask";
import type { NumbersOptions, NumbersReport } from "../tools/numbers";
import { columnName, looseName } from "../tools/shared";
import type { ShopifyOptions } from "../tools/shopify";
import type { SplitOptions } from "../tools/split";
import type { TemplateColumn, TemplateOptions } from "../tools/template";
import type { AnalyzeOptions, FileFacts } from "../tools/types";
import type { XmlOptions, XmlReport } from "../tools/xml";
import type { ZerosOptions, ZerosReport } from "../tools/zeros";

/**
 * A step is one tool with its settings, in a form that fits other files. Settings on screen
 * point at columns by position. Here they use the column's name, because the next file may
 * have its columns in another order.
 */
export interface Step {
  tool: ToolId;
  read: StepRead;
  options: unknown;
  /** Which of the files this step makes goes to the next step. The first, unless set. */
  pass?: number;
}

export interface StepRead {
  /** Used only for files that don't say how they are encoded. */
  encoding?: Encoding;
  delimiter?: Delimiter;
  /** Only when one was picked. Otherwise each workbook's first sheet with a table is read. */
  sheet?: string;
  expected?: number;
  /** Left out when the tool looks at every column. */
  columns?: ColumnRef[];
  trim?: boolean;
  ignoreCase?: boolean;
}

/** A column by name. `nth` tells columns with the same name apart, from 0. */
export interface ColumnRef {
  name: string;
  nth: number;
}

/** What a tool reads. */
export type Kind = "csv" | "json" | "xml" | "edi" | "text" | "bank";
export const reads: Record<ToolId, Kind> = {
  split: "csv", zeros: "csv", columns: "csv", encoding: "csv", duplicates: "csv", merge: "csv", compare: "csv", lookup: "csv", dates: "csv", numbers: "csv", template: "csv", mask: "csv", shopify: "csv",
  bank: "bank", json: "json", jsontable: "json", xml: "xml", base64: "text", edi850: "edi", edi855: "edi", edi856: "edi", edi810: "edi", edi997: "edi",
};

/** Tools that also open Excel workbooks. The zeros tool repairs what Excel does, so it needs the file from before. */
export const opensWorkbooks = (tool: ToolId) => reads[tool] === "csv" && tool !== "zeros";

/** What a tool's result can be used as, for tools whose result is one file that others can read. */
export const makes: Partial<Record<ToolId, Kind>> = {
  columns: "csv", encoding: "csv", duplicates: "csv", dates: "csv", shopify: "csv", merge: "csv", lookup: "csv", numbers: "csv", template: "csv", mask: "csv", bank: "csv",
  json: "json", jsontable: "csv", xml: "csv", edi850: "csv", edi855: "csv", edi856: "csv", edi810: "csv", edi997: "csv",
};

export function refTo(columns: string[], index: number): ColumnRef {
  const name = columns[index] ?? "";
  return { name, nth: columns.slice(0, index).filter((c) => c === name).length };
}

const label = (ref: ColumnRef) => `“${ref.name.trim() || "a column without a name"}”`;

/** Finds a column in another file. Spelling may differ only in capitals, spaces, and signs, and only when one column fits. */
export function findColumn(columns: string[], ref: ColumnRef): number | null {
  let seen = 0;
  for (let i = 0; i < columns.length; i++) if (columns[i] === ref.name && seen++ === ref.nth) return i;
  const loose = looseName(ref.name);
  if (!loose || ref.nth) return null;
  const close = columns.flatMap((c, i) => (looseName(c) === loose ? [i] : []));
  return close.length === 1 ? close[0] : null;
}

export function needColumn(columns: string[], ref: ColumnRef, notes?: string[]): number {
  const found = findColumn(columns, ref);
  if (found === null) throw new UserError(`This file has no ${label(ref)} column, which the settings use.`);
  if (columns[found] !== ref.name) notes?.push(`Used the column “${columnName(columns, found)}” for ${label(ref)}.`);
  return found;
}

interface Fitted<Options> {
  options: Options;
  /** Anything that worked out differently from the file the settings came from. */
  notes: string[];
}

interface Rule<Report, Options, Saved> {
  save(options: Options, report: Report, read: AnalyzeOptions): Saved;
  /** Throws a UserError when the settings don't answer a question this file raises. */
  fit(saved: Saved, report: Report, fileName: string): Fitted<Options>;
  /** Continues the tool's short name: "Remove duplicate rows: ___". */
  describe(saved: Saved, read: StepRead): string;
}

const same = <Report, Options extends object>(describe: (saved: Options, read: StepRead) => string): Rule<Report, Options, Options> => ({
  save: (options) => options,
  fit: (options) => ({ options, notes: [] }),
  describe,
});

const list = (names: string[], most = 4) => names.slice(0, most).join(", ") + (names.length > most ? `, and ${names.length - most} more` : "");
const names = (refs: ColumnRef[]) => list(refs.map((r) => r.name.trim() || "unnamed"));
const format = (options: { format: "xlsx" | "csv" }) => (options.format === "xlsx" ? "save as Excel" : "save as CSV");
type HasFacts = { facts: FileFacts };

interface SavedZeros {
  text: ColumnRef[];
  /** At risk, but left as numbers on purpose. */
  plain: ColumnRef[];
}
const atRisk = (column: ZerosReport["columns"][number]) => Object.entries(column.risks).some(([risk, n]) => risk !== "lost" && n > 0);

const zeros: Rule<ZerosReport, ZerosOptions, SavedZeros> = {
  save: ({ textColumns }, r) => {
    const ref = (i: number) => refTo(r.facts.columns, i);
    return {
      text: textColumns.map(ref),
      plain: r.columns.flatMap((c, i) => (atRisk(c) && !textColumns.includes(i) ? [ref(i)] : [])),
    };
  },
  fit(saved, r) {
    const { columns } = r.facts;
    const notes: string[] = [];
    const chosen = new Set<number>();
    for (const ref of saved.text) {
      const i = findColumn(columns, ref);
      if (i === null) notes.push(`This file has no ${label(ref)} column.`);
      else chosen.add(i);
    }
    const plain = new Set(saved.plain.map((ref) => findColumn(columns, ref)));
    const added = r.columns.flatMap((c, i) => (atRisk(c) && !chosen.has(i) && !plain.has(i) ? [i] : []));
    added.forEach((i) => chosen.add(i));
    if (added.length) notes.push(`Also kept as text, because Excel would change ${added.length === 1 ? "it" : "them"}: ${list(added.map((i) => columnName(columns, i)))}.`);
    return { options: { textColumns: [...chosen].sort((a, b) => a - b) }, notes };
  },
  describe: ({ text }) => (text.length ? `keep ${names(text)} as text` : "keep values Excel would change as text"),
};

type SavedColumns = Omit<ColumnsOptions, "mergeColumn"> & { mergeColumn: ColumnRef | null };
const columns: Rule<HasFacts, ColumnsOptions, SavedColumns> = {
  save: (o, r) => ({ ...o, mergeColumn: o.extra === "merge" ? refTo(r.facts.columns, o.mergeColumn) : null }),
  fit(saved, r) {
    const notes: string[] = [];
    return { options: { ...saved, mergeColumn: saved.mergeColumn ? needColumn(r.facts.columns, saved.mergeColumn, notes) : 0 }, notes };
  },
  describe: (o) =>
    [
      o.extra === "aside" ? "put rows with extra values in a review file" : o.extra === "merge" ? `join extra values into ${names([o.mergeColumn!])}` : "keep rows with extra values",
      o.short === "pad" ? "fill short rows with empty cells" : o.short === "aside" ? "put short rows in a review file" : "keep short rows",
    ].join(", "),
};

type SavedDuplicates = Omit<DuplicatesOptions, "picks">;
const duplicates: Rule<HasFacts, DuplicatesOptions, SavedDuplicates> = {
  // Rows picked by hand belong to one file only.
  save: ({ keep, exact }) => ({ keep, exact }),
  fit: (saved) => ({ options: { ...saved, picks: {} }, notes: [] }),
  describe: ({ keep }, read) =>
    `match by ${read.columns ? names(read.columns) : "every column"}, keep the ${keep === "fullest" ? "most complete" : keep} row`,
};

type SavedDates = Omit<DatesOptions, "order"> & { order: { column: ColumnRef; as: "dmy" | "mdy" | "leave" }[] };
const dates: Rule<DatesReport, DatesOptions, SavedDates> = {
  save: (o, r) => ({
    ...o,
    order: Object.entries(o.order).map(([i, as]) => ({ column: refTo(r.facts.columns, Number(i)), as })),
  }),
  fit(saved, r) {
    const order: DatesOptions["order"] = {};
    for (const { column, as } of saved.order) {
      const i = findColumn(r.facts.columns, column);
      if (i === null) continue; // A missing date column has already stopped the file.
      const found = r.columns.find((c) => c.index === i);
      // The file itself can show that the saved answer is wrong for it.
      if (found?.unclear && ((as === "dmy" && found.monthFirst && !found.dayFirst) || (as === "mdy" && found.dayFirst && !found.monthFirst)))
        throw new UserError(`Clear dates in ${label(column)} are ${as === "dmy" ? "month" : "day"} first, but the settings read unclear ones as ${as === "dmy" ? "day" : "month"} first. Open this file by itself to decide.`);
      order[i] = as;
    }
    return { options: { ...saved, order }, notes: [] };
  },
  describe: ({ style, order }, read) =>
    [
      `write ${read.columns ? names(read.columns) : "dates"} as ${{ iso: "2026-03-04", dmy: "04/03/2026 (day first)", mdy: "03/04/2026 (month first)", long: "4 Mar 2026" }[style]}`,
      ...order.map(({ column, as }) => (as === "leave" ? `leave unclear dates in ${names([column])}` : `read unclear dates in ${names([column])} as ${as === "dmy" ? "day" : "month"} first`)),
    ].join(", "),
};

type SavedNumbers = Omit<NumbersOptions, "marks"> & { marks: { column: ColumnRef; as: NumbersOptions["marks"][number] }[] };
const numbers: Rule<NumbersReport, NumbersOptions, SavedNumbers> = {
  save: (o, r) => ({ ...o, marks: Object.entries(o.marks).map(([i, as]) => ({ column: refTo(r.facts.columns, Number(i)), as })) }),
  fit(saved, r) {
    const marks: NumbersOptions["marks"] = {};
    for (const { column, as } of saved.marks) {
      const i = findColumn(r.facts.columns, column);
      if (i === null) continue; // A missing column has already stopped the file.
      const found = r.columns.find((c) => c.index === i);
      const other = as === "dot" ? "comma" : "dot";
      if (found?.unclear && as !== "leave" && found[other] && !found[as])
        throw new UserError(`Clear numbers in ${label(column)} have a ${other} before the decimals, but the settings read unclear ones with a ${as}. Open this file by itself to decide.`);
      marks[i] = as;
    }
    return { options: { ...saved, marks }, notes: [] };
  },
  describe: ({ style, percent, currency, marks }, read) =>
    [
      `write ${read.columns ? names(read.columns) : "numbers"} as ${style === "dot" ? "1234.56" : "1234,56"}`,
      ...marks.map(({ column, as }) => (as === "leave" ? `leave unclear numbers in ${names([column])}` : `read a ${as} in ${names([column])} as the start of the decimals`)),
      ...(percent === "keep" ? [] : [percent === "divide" ? "divide percentages by 100" : "remove percent signs"]),
      ...(currency === "column" ? ["put currencies in a new column"] : []),
    ].join(", "),
};

type SavedTemplate = Omit<TemplateOptions, "columns"> & { columns: (Omit<TemplateColumn, "from"> & { from: ColumnRef | null })[]; left: string[] };
const template: Rule<HasFacts, TemplateOptions, SavedTemplate> = {
  save(o, r) {
    const { columns } = r.facts;
    const used = new Set(o.columns.map((c) => c.from));
    return { ...o, columns: o.columns.map((c) => ({ ...c, from: c.from === null ? null : refTo(columns, c.from) })), left: columns.filter((_, i) => !used.has(i)) };
  },
  fit({ left, ...saved }, r) {
    const { columns } = r.facts;
    const notes: string[] = [];
    const fitted = saved.columns.map((c) => ({ ...c, from: c.from && needColumn(columns, c.from, notes) }));
    const used = new Set(fitted.map((c) => c.from));
    const extra = columns.flatMap((name, i) => (used.has(i) || left.includes(name) ? [] : [columnName(columns, i)]));
    if (extra.length) notes.push(`This file has columns the settings don’t mention, and they were left out: ${list(extra)}.`);
    return { options: { ...saved, columns: fitted }, notes };
  },
  describe: ({ columns }) => `write the columns ${list(columns.map((c) => c.name.trim()))}`,
};

const maskWords: Record<MaskAction, string> = { keep: "keep", code: "replace with codes", part: "partly hide", text: "hide details inside", year: "keep only the year of", blank: "empty", remove: "remove" };
/** Only decisions: columns that were hidden, and columns that were kept although something personal was found. */
type SavedMask = Omit<MaskOptions, "actions"> & { actions: { column: ColumnRef; action: MaskAction }[] };
const mask: Rule<MaskReport, MaskOptions, SavedMask> = {
  save: ({ actions, ...o }, r) => ({
    ...o,
    actions: r.columns.flatMap(({ index, kind }) => {
      const action = actions[index] ?? "keep";
      return action !== "keep" || kind ? [{ column: refTo(r.facts.columns, index), action }] : [];
    }),
  }),
  fit(saved, r) {
    const { columns } = r.facts;
    const notes: string[] = [];
    const actions: MaskOptions["actions"] = {};
    for (const { column, action } of saved.actions) {
      // A column to hide may be here under another name, so going on without it isn't safe.
      const i = action === "keep" ? findColumn(columns, column) : needColumn(columns, column, notes);
      if (i !== null) actions[i] = action;
    }
    const added = r.columns.filter((c) => !(c.index in actions) && suggestedAction(c.kind) !== "keep");
    for (const c of added) actions[c.index] = suggestedAction(c.kind);
    if (added.length) notes.push(`Also hidden, because ${added.length === 1 ? "it" : "they"} may hold personal data: ${list(added.map((c) => columnName(columns, c.index)))}.`);
    return { options: { ...saved, actions }, notes };
  },
  describe: ({ actions }) =>
    (Object.keys(maskWords) as MaskAction[])
      .filter((action) => action !== "keep")
      .flatMap((action) => {
        const those = actions.filter((a) => a.action === action).map((a) => a.column);
        return those.length ? [`${maskWords[action]} ${names(those)}`] : [];
      })
      .join(", ") || "hide personal data that is found",
};

const json: Rule<unknown, JsonOptions, Omit<JsonOptions, "show">> = {
  save: ({ layout, words, zeros }) => ({ layout, words, zeros }),
  fit: (saved) => ({ options: { ...saved, show: 100 }, notes: [] }),
  describe: ({ layout }) => ({ keep: "keep the spacing", pretty: "indent the result", compact: "remove extra spaces" })[layout],
};

const jsontable: Rule<JsonTableReport, JsonTableOptions, JsonTableOptions> = {
  save: (o) => o,
  fit(saved, r) {
    const at = r.sources.findIndex((s) => s.path === saved.source);
    if (at < 0) throw new UserError(`This file has no records in “${readable(saved.source)}”, where the settings look for them.`);
    if (saved.lists !== "rows" || r.lists[at].some((l) => l.path === saved.expand)) return { options: saved, notes: [] };
    return { options: { ...saved, lists: "cell" }, notes: [`No record in this file has a “${readable(saved.expand)}” list, so each record is one row.`] };
  },
  describe: (o) =>
    [
      `take the records in ${o.source ? readable(o.source) : "the whole file"}`,
      o.lists === "rows" ? `one row for each item in ${readable(o.expand)}` : o.lists === "sheets" ? "a separate table for each list" : "each list in one cell",
      format(o),
    ].join(", "),
};

type SavedXml = Omit<XmlOptions, "record" | "fields"> & { record: string; fields: string[]; left: string[] };
const xml: Rule<XmlReport, XmlOptions, SavedXml> = {
  save(o, r) {
    const at = r.records.findIndex((x) => x.id === o.record);
    const [fields, left] = [true, false].map((on) => r.fields[at].filter((f) => o.fields.includes(f.key) === on).map((f) => f.label));
    return { ...o, record: r.records[at].path, fields, left };
  },
  fit({ record, fields, left, ...rest }, r) {
    const at = r.records.findIndex((x) => x.path === record);
    if (at < 0) throw new UserError(`This file has no “${record}” records that repeat, and the settings make one row from each.`);
    const here = r.fields[at];
    const missing = fields.filter((name) => !here.some((f) => f.label === name));
    if (missing.length === fields.length) throw new UserError("None of the fields the settings use are in this file.");
    const added = here.filter((f) => !f.outside && !fields.includes(f.label) && !left.includes(f.label)).map((f) => f.label);
    return {
      options: { ...rest, record: r.records[at].id, fields: here.filter((f) => fields.includes(f.label)).map((f) => f.key) },
      notes: [
        ...(missing.length ? [`Not in this file: ${list(missing)}.`] : []),
        ...(added.length ? [`This file has fields the settings don’t mention, and they were left out: ${list(added)}.`] : []),
      ],
    };
  },
  describe: (o) => [`one row for each ${o.record.split("/").at(-1)}, with ${list(o.fields)}`, format(o)].join(", "),
};

const base64: Rule<Base64Report, Base64Options, Pick<Base64Options, "skipStray">> = {
  save: ({ skipStray }) => ({ skipStray }),
  fit({ skipStray }, r, fileName) {
    const base = baseName(fileName);
    const ending = `.${r.kind.extension}`;
    return { options: { skipStray, name: base.toLowerCase().endsWith(ending) ? base : base + ending }, notes: [] };
  },
  describe: () => "save with the detected file type",
};

const edi: Rule<unknown, EdiOptions, Omit<EdiOptions, "document">> = {
  save: ({ everything, format, exact }) => ({ everything, format, exact }),
  fit: (saved) => ({ options: { ...saved, document: 0 }, notes: [] }),
  describe: (o) => [format(o), ...(o.everything ? ["add a table of all segments"] : [])].join(", "),
};

/** Merging, comparing, and matching already take several files, and their choices belong to those files, so they aren't here. */
const rules = {
  split: same<HasFacts, SplitOptions>((o) => (o.by === "rows" ? `${formatCount(o.rowsPerFile)} rows in each file` : `up to ${formatCount(o.mbPerFile)} MB in each file`)),
  zeros,
  columns,
  encoding: same<HasFacts, EncodingOptions>((o) => (o.repair ? "repair garbled text and save as UTF-8" : "save as UTF-8")),
  duplicates,
  dates,
  numbers,
  template,
  mask,
  bank: same<unknown, BankOptions>((o) => [format(o), ...(o.amounts === "two" ? ["money in and out in separate columns"] : []), ...(o.order === "file" ? [] : [`${o.order} first`]), o.account === "full" ? "whole account numbers" : "last four digits of account numbers"].join(", ")),
  shopify: same<HasFacts, ShopifyOptions>((o) => {
    const fixes = [o.headings && "headings", o.handles && "handles", o.money && "prices", o.yesNo && "yes and no values", o.defaults && "missing defaults"].filter((f) => f !== false);
    return fixes.length ? `correct ${fixes.join(", ")}` : "check only";
  }),
  json,
  jsontable,
  xml,
  base64,
  edi850: edi,
  edi855: edi,
  edi856: edi,
  edi997: edi,
  edi810: edi,
};
const ruleFor = (tool: ToolId) => (rules as unknown as Partial<Record<ToolId, Rule<unknown, unknown, unknown>>>)[tool];

/** Whether a tool's settings can be used on other files. */
export const repeatable = (tool: ToolId) => ruleFor(tool) !== undefined;

/** Turns the settings on screen into a step. */
export function toStep(tool: ToolId, report: unknown, read: AnalyzeOptions, options: unknown, pass?: number): Step {
  const { encoding, delimiter, sheet, expected, trim, ignoreCase } = read;
  const facts = (report as { facts: Partial<FileFacts> }).facts;
  // Dates and numbers are found by looking at the values, so the step records which columns those were.
  const looked = tool === "dates" || tool === "numbers" ? (report as DatesReport | NumbersReport).columns.map((c) => c.index) : read.columns;
  const step: Step = {
    tool,
    read: { encoding, delimiter, sheet, expected, trim, ignoreCase, columns: looked && facts.columns && looked.map((i) => refTo(facts.columns!, i)) },
    options: ruleFor(tool)!.save(options, report, read),
    pass,
  };
  // The same shape it will have after being saved.
  return JSON.parse(JSON.stringify(step)) as Step;
}

export const fitOptions = (step: Step, report: unknown, fileName: string) => ruleFor(step.tool)!.fit(step.options, report, fileName);
export const describeStep = (step: Step) => ruleFor(step.tool)!.describe(step.options, step.read) + (step.read.sheet === undefined ? "" : `, from the sheet “${step.read.sheet}”`);
