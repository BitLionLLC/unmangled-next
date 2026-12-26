import { type Delimiter } from "../csv/read";
import { csvRow, detach, isFormulaLike, TextBlob } from "../csv/write";
import { baseName, plural } from "../format";
import { hasExtra } from "./merge";
import { columnName, conversionNotes, eachRow, formulaNotes, freeLimitNote, looseName, rowWriter, scan } from "./shared";
import type { FileFacts, OutputFile, Tool } from "./types";

/** One column of the result. */
export interface TemplateColumn {
  name: string;
  /** The position of the column its values come from. */
  from: number | null;
  /** Written where there is no value: in every row when `from` is null. */
  fill: string;
}

export interface TemplateOptions {
  columns: TemplateColumn[];
  /** True once the columns came from a template, not from the file itself. */
  given: boolean;
  delimiter: Delimiter;
  exact: boolean;
}

export interface TemplateReport {
  facts: FileFacts;
  /** The start of the first filled value in each column, to tell columns apart. */
  examples: string[];
  extraRows: number;
  formulaRows: number;
}

/** How a column got its values. "similar" is worth a second look. */
export type Match = "same" | "similar" | "chosen" | "fixed" | "none";

export interface TemplatePreview {
  matches: Match[];
  rows: { line: number; cells: string[] }[];
  /** Columns of the file that the result doesn't use. */
  leftOut: number[];
  /** Names used more than once. */
  repeated: string[];
  blocked: string | null;
}

interface TemplateState {
  facts: FileFacts;
  eol: string;
  samples: { line: number; cells: string[] }[];
  extraRows: number;
}

/** Headings that mean the same thing. Only pairs that are safe to suggest, because the visitor checks them. */
const synonyms = [
  ["email", "emailaddress", "mail", "emailid"],
  ["firstname", "givenname", "fname", "forename"],
  ["lastname", "surname", "familyname", "lname"],
  ["name", "fullname"],
  ["phone", "phonenumber", "telephone", "tel", "phoneno"],
  ["mobile", "mobilephone", "cell", "cellphone", "mobilenumber"],
  ["zip", "zipcode", "postalcode", "postcode"],
  ["address", "address1", "addressline1", "street", "streetaddress"],
  ["address2", "addressline2"],
  ["city", "town"],
  ["state", "province", "region", "stateprovince"],
  ["company", "companyname", "organization", "organisation"],
  ["quantity", "qty"],
  ["sku", "itemnumber", "itemno", "productcode", "itemcode"],
  ["barcode", "upc", "ean", "gtin"],
  ["amount", "total"],
  ["description", "details"],
  ["dateofbirth", "birthdate", "birthday", "dob"],
];
const meaning = new Map(synonyms.flatMap((words, i) => words.map((word) => [word, i] as const)));
const alike = (a: string, b: string) => {
  const [x, y] = [looseName(a), looseName(b)];
  return x !== "" && (x === y || (meaning.has(x) && meaning.get(x) === meaning.get(y)));
};

/** Finds a source for each heading of a template: the same name first, then the same letters, then the same meaning. */
export function matchTemplate(headings: string[], columns: string[]): TemplateColumn[] {
  const free = new Set(columns.keys());
  const from = headings.map((): number | null => null);
  const tests = [
    (a: string, b: string) => a.trim() !== "" && a.trim() === b.trim(),
    (a: string, b: string) => looseName(a) !== "" && looseName(a) === looseName(b),
    alike,
  ];
  for (const test of tests)
    headings.forEach((heading, i) => {
      if (from[i] !== null) return;
      const found = [...free].find((c) => test(heading, columns[c]));
      if (found === undefined) return;
      from[i] = found;
      free.delete(found);
    });
  return headings.map((heading, i) => ({ name: heading.trim() || `Column ${i + 1}`, from: from[i], fill: "" }));
}

/** The file's own columns, as a place to start without a template. */
export const ownColumns = (columns: string[]): TemplateColumn[] => columns.map((_, i) => ({ name: columnName(columns, i), from: i, fill: "" }));

const matchOf = ({ name, from, fill }: TemplateColumn, columns: string[]): Match =>
  from === null ? (fill ? "fixed" : "none") : columnName(columns, from) === name ? "same" : alike(name, columns[from] ?? "") ? "similar" : "chosen";

const place = (columns: TemplateColumn[], cells: string[]) =>
  columns.map(({ from, fill }) => {
    const value = from === null ? "" : (cells[from] ?? "");
    return value.trim() ? value : fill || value;
  });

export const template: Tool<TemplateState, TemplateReport, TemplateOptions, TemplatePreview> = {
  async analyze(blob, read, ctx) {
    const samples: TemplateState["samples"] = [];
    let examples: string[] = [];
    let missing = 0;
    let width = 0;
    let extraRows = 0;
    let formulaRows = 0;
    const { facts, eol } = await scan(
      blob, read, ctx,
      ({ cells, line }) => {
        if (cells.some(isFormulaLike)) formulaRows++;
        if (hasExtra(cells, width)) return void extraRows++;
        if (samples.length < 8) samples.push({ line, cells: cells.map(detach) });
        if (!missing) return;
        for (let i = 0; i < width; i++)
          if (!examples[i] && cells[i]?.trim()) {
            examples[i] = detach(cells[i].trim().slice(0, 40));
            missing--;
          }
      },
      (header) => {
        width = missing = header.length;
        examples = header.map(() => "");
      },
    );
    return { state: { facts, eol, samples, extraRows }, report: { facts, examples, extraRows, formulaRows } };
  },

  preview({ facts, samples }, { columns }) {
    const used = new Set(columns.map((c) => c.from));
    const names = columns.map((c) => c.name.trim().toLowerCase());
    return {
      matches: columns.map((c) => matchOf(c, facts.columns)),
      rows: samples.map(({ line, cells }) => ({ line, cells: place(columns, cells) })),
      leftOut: facts.columns.flatMap((_, i) => (used.has(i) ? [] : [i])),
      repeated: [...new Set(columns.filter((c, i) => c.name.trim() && names.indexOf(names[i]) !== i).map((c) => c.name.trim()))],
      blocked: !columns.length
        ? "Add at least one column."
        : columns.every((c) => c.from === null)
          ? "None of the columns takes its values from your file yet. Choose a source for at least one."
          : columns.some((c) => !c.name.trim())
            ? "One of the columns has no name. Give it one, or remove it."
            : null,
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol } = state;
    const { columns, delimiter } = options;
    const width = facts.columns.length;
    const writer = rowWriter(delimiter, options.exact);
    const out = new TextBlob(facts.hasBom);
    const review = new TextBlob(facts.hasBom);
    const headings = columns.map((c) => c.name.trim());
    // A template's headings are written as they are. An apostrophe would make the import fail.
    out.write((options.given ? csvRow(headings, delimiter) : writer.row(headings)) + eol);
    review.write(writer.row(["line_number", ...facts.columns]) + eol);
    writer.formulas = 0;
    let filled = 0;
    await eachRow(blob, facts, ctx, ({ cells, line }) => {
      if (out.rows >= maxRows) return false;
      if (hasExtra(cells, width)) {
        review.write(writer.row([String(line), ...cells]) + eol);
        review.rows++;
        return;
      }
      const row = place(columns, cells);
      if (columns.some((c) => c.from !== null && c.fill && !(cells[c.from] ?? "").trim())) filled++;
      out.write(writer.row(row) + eol);
      out.rows++;
    });
    const base = baseName(fileName);
    const files: OutputFile[] = [{ name: `${base}-for-import.csv`, blob: out.finish(), rows: out.rows }];
    if (review.rows) files.push({ name: `${base}-needs-review.csv`, blob: review.finish(), rows: review.rows });
    const used = new Set(columns.map((c) => c.from));
    const left = facts.columns.flatMap((_, i) => (used.has(i) ? [] : [columnName(facts.columns, i)]));
    const renamed = columns.filter((c) => c.from !== null && columnName(facts.columns, c.from) !== c.name.trim());
    const fixed = columns.filter((c) => c.from === null);
    const some = (names: string[]) => names.slice(0, 12).join(", ") + (names.length > 12 ? `, and ${names.length - 12} more` : "");
    const skipped = facts.rows - out.rows - state.extraRows;
    const notes = [`The file has ${plural(columns.length, "column")}, in the order you chose.`];
    if (renamed.length) notes.push(`Renamed: ${some(renamed.map((c) => `${columnName(facts.columns, c.from!)} to ${c.name.trim()}`))}.`);
    if (fixed.some((c) => c.fill)) notes.push(`The same value in every row: ${some(fixed.filter((c) => c.fill).map((c) => c.name.trim()))}.`);
    if (fixed.some((c) => !c.fill)) notes.push(`Left empty: ${some(fixed.filter((c) => !c.fill).map((c) => c.name.trim()))}.`);
    if (filled) notes.push(`${plural(filled, "row")} had empty cells that were filled with the text you chose.`);
    if (left.length) notes.push(`Columns of your file that were left out: ${some(left)}.`);
    if (review.rows) notes.push(`${plural(review.rows, "row")} had more values than headings, so ${review.rows === 1 ? "it was" : "they were"} saved in a separate file.`);
    notes.push(...conversionNotes(facts), ...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (skipped > 0) notes.push(freeLimitNote(skipped));
    return {
      files,
      summary: { read: facts.rows, changed: out.rows, removed: 0, skipped: facts.rows - out.rows, written: out.rows, notes },
    };
  },
};
