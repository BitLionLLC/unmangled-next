import { compactKey } from "../csv/keys";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { baseName, plural } from "../format";
import { readDate } from "./dates";
import { byHeading, type Findable, inspect, type Personal, replacePersonal } from "./personal";
import { columnName, conversionNotes, eachRow, formulaNotes, freeLimitNote, rowWriter, scan } from "./shared";
import type { FileFacts, Tool } from "./types";

/**
 * "code" gives each value a stand-in that is the same wherever the value appears. "part" keeps
 * a hint of it. "text" hides only what it recognizes inside a longer text.
 */
export type MaskAction = "keep" | "code" | "part" | "text" | "year" | "blank" | "remove";

export interface MaskOptions {
  /** By position. Columns that aren't listed are kept. */
  actions: Record<number, MaskAction>;
  exact: boolean;
}

export interface MaskColumn {
  index: number;
  /** What the column seems to hold, or null when nothing was recognized. */
  kind: Personal | "text" | null;
  /** For a column of text: how many rows hold each kind. */
  inside: Partial<Record<Findable, number>>;
}

export interface MaskReport {
  facts: FileFacts;
  columns: MaskColumn[];
  /** Rows whose cells don't line up with the headings. They are left out, because their values could be anywhere. */
  unevenRows: number;
  firstUneven: number;
  formulaRows: number;
}

export interface MaskPreview {
  /** The columns that stay, in order. */
  columns: number[];
  rows: { line: number; cells: { before: string; after: string }[] }[];
  /** Columns that are kept although something personal was recognized in them. */
  exposed: number[];
  rowsTotal: number;
  blocked: string | null;
}

interface MaskState {
  facts: FileFacts;
  eol: string;
  columns: MaskColumn[];
  samples: { line: number; cells: string[] }[];
  unevenRows: number;
}

export const kindNames: Record<Personal, string> = {
  name: "names", email: "email addresses", phone: "phone numbers", address: "street addresses", birth: "dates of birth", card: "card numbers", ssn: "Social Security numbers",
  iban: "bank account numbers", ip: "IP addresses", number: "ID or account numbers", area: "postal codes or cities",
};
const labels: Record<Findable, string> = { email: "[email]", phone: "[phone]", card: "[card number]", ssn: "[SSN]", iban: "[bank account]", ip: "[IP address]" };

/** What fits each kind best. Postal codes and cities are left for the visitor to decide. */
export const suggestedAction = (kind: MaskColumn["kind"]): MaskAction =>
  kind === null || kind === "area" ? "keep" : kind === "text" ? "text" : kind === "birth" ? "year" : "code";

const uneven = (cells: string[], width: number) => cells.length < width || (cells.length > width && cells.slice(width).some((c) => c.trim()));

/** Keeps a hint of a value: the last four digits of a number, the ending of an address, or a first letter. */
export function maskPart(value: string, kind: MaskColumn["kind"]): string {
  const text = value.trim();
  const at = text.lastIndexOf("@");
  if (at > 0) return `${[...text][0]}***${text.slice(at)}`;
  const digits = text.replace(/\D/g, "").length;
  // Short numbers would be easy to guess from their last four digits.
  if (digits >= 8 && digits >= text.replace(/[^\p{L}\p{N}]/gu, "").length / 2) {
    let left = digits;
    return text.replace(/[\p{L}\p{N}]/gu, (c) => (/\d/.test(c) && left-- <= 4 ? c : "*"));
  }
  if (kind === "area") return `${text.slice(0, Math.min(3, Math.floor(text.length / 2)))}***`;
  return text.split(/\s+/).map((word) => `${[...word][0]}***`).join(" ");
}

/** Hands out stand-ins. The same value always gets the same one, whatever its capitals and spaces. */
class Codes {
  private given = new Map<string, Map<string, number>>();
  of(value: string, kind: MaskColumn["kind"]): string {
    const prefix = kind === null || kind === "text" ? "value" : kind;
    const key = compactKey(value.trim().replace(/\s+/g, " ").toLowerCase());
    let numbers = this.given.get(prefix);
    if (!numbers) this.given.set(prefix, (numbers = new Map()));
    let number = numbers.get(key);
    if (number === undefined) numbers.set(key, (number = numbers.size + 1));
    // example.com is reserved for examples, so nobody can receive mail there.
    return prefix === "email" ? `person${number}@example.com` : `${prefix}-${number}`;
  }
}

function hide(value: string, action: MaskAction, kind: MaskColumn["kind"], codes: Codes): string {
  if (!value.trim() || action === "keep") return value;
  switch (action) {
    case "code":
      return codes.of(value, kind);
    case "part":
      return maskPart(value, kind);
    case "text":
      return replacePersonal(value, (found) => labels[found]);
    case "year": {
      const date = readDate(value);
      if (date.kind === "unreadable") return "";
      return "shortYear" in date && date.shortYear ? "" : String(date.year).padStart(4, "0");
    }
    default:
      return "";
  }
}

const actionOf = (options: MaskOptions, index: number) => options.actions[index] ?? "keep";

export const mask: Tool<MaskState, MaskReport, MaskOptions, MaskPreview> = {
  async analyze(blob, read, ctx) {
    let tallies: { filled: number; whole: Map<Findable, number>; inside: Map<Findable, number> }[] = [];
    const samples: MaskState["samples"] = [];
    let width = 0;
    let unevenRows = 0;
    let firstUneven = 0;
    let formulaRows = 0;
    const { facts, eol } = await scan(
      blob, read, ctx,
      ({ cells, line }) => {
        if (uneven(cells, width)) {
          firstUneven ||= line;
          return void unevenRows++;
        }
        if (cells.some(isFormulaLike)) formulaRows++;
        if (samples.length < 8) samples.push({ line, cells: cells.slice(0, width).map(detach) });
        for (let i = 0; i < width; i++) {
          if (!cells[i].trim()) continue;
          const tally = tallies[i];
          tally.filled++;
          const { whole, inside } = inspect(cells[i]);
          if (!inside.length) continue;
          if (whole) tally.whole.set(whole, (tally.whole.get(whole) ?? 0) + 1);
          // One in ten long numbers passes the card check by chance, so a bare number proves nothing alone.
          if (whole !== "card" || !/^\d+$/.test(cells[i].trim())) for (const kind of new Set(inside)) tally.inside.set(kind, (tally.inside.get(kind) ?? 0) + 1);
        }
      },
      (header) => {
        width = header.length;
        tallies = header.map(() => ({ filled: 0, whole: new Map(), inside: new Map() }));
      },
    );
    const guesses = facts.columns.map(byHeading);
    const kinds = facts.columns.map((_, i): MaskColumn["kind"] => {
      const { filled, whole, inside } = tallies[i];
      const guess = guesses[i];
      if (guess && guess !== "maybe") return guess;
      const [kind, count] = [...whole].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
      if (kind && count >= filled / 2) return kind;
      return inside.size ? "text" : null;
    });
    // A column called "name" holds people when the file has other details about people.
    const people = kinds.some((kind) => kind && kind !== "area" && kind !== "text" && kind !== "ip");
    const columns = facts.columns.map((_, index): MaskColumn => ({
      index,
      kind: guesses[index] === "maybe" && people && (kinds[index] === null || kinds[index] === "text") ? "name" : kinds[index],
      inside: Object.fromEntries(tallies[index].inside),
    }));
    return { state: { facts, eol, columns, samples, unevenRows }, report: { facts, columns, unevenRows, firstUneven, formulaRows } };
  },

  preview({ facts, columns, samples, unevenRows }, options) {
    const stay = columns.filter((c) => actionOf(options, c.index) !== "remove");
    const codes = new Codes();
    const rowsTotal = facts.rows - unevenRows;
    return {
      columns: stay.map((c) => c.index),
      rows: samples.map(({ line, cells }) => ({ line, cells: stay.map(({ index, kind }) => ({ before: cells[index], after: hide(cells[index], actionOf(options, index), kind, codes) })) })),
      exposed: columns.filter((c) => c.kind && actionOf(options, c.index) === "keep").map((c) => c.index),
      rowsTotal,
      blocked: !stay.length
        ? "Every column is set to be removed. Keep at least one."
        : !rowsTotal
          ? "No row lines up with the headings, so nothing can be hidden safely. Repair the columns first."
          : columns.every((c) => actionOf(options, c.index) === "keep")
            ? "Nothing is set to be hidden yet. Choose what to do with at least one column."
            : null,
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol, columns } = state;
    const width = facts.columns.length;
    const stay = columns.filter((c) => actionOf(options, c.index) !== "remove");
    const writer = rowWriter(facts.delimiter, options.exact);
    const out = new TextBlob(facts.hasBom);
    out.write(writer.row(stay.map((c) => facts.columns[c.index])) + eol);
    writer.formulas = 0;
    const codes = new Codes();
    let changed = 0;
    let left = 0;
    await eachRow(blob, facts, ctx, ({ cells }) => {
      if (out.rows >= maxRows) return false;
      if (uneven(cells, width)) return void left++;
      let different = stay.length < columns.length;
      const row = stay.map(({ index, kind }) => {
        const after = hide(cells[index], actionOf(options, index), kind, codes);
        if (after !== cells[index]) different = true;
        return after;
      });
      if (different) changed++;
      out.write(writer.row(row) + eol);
      out.rows++;
    });
    const named = (action: MaskAction) => columns.filter((c) => actionOf(options, c.index) === action).map((c) => columnName(facts.columns, c.index));
    const say: [MaskAction, string][] = [
      ["remove", "Columns removed"], ["code", "Replaced with codes"], ["part", "Partly hidden"], ["text", "Hidden inside text, where recognized"], ["year", "Only the year kept"], ["blank", "Emptied"],
    ];
    const notes = say.flatMap(([action, text]) => (named(action).length ? [`${text}: ${named(action).join(", ")}.`] : []));
    const exposed = columns.filter((c) => c.kind && actionOf(options, c.index) === "keep").map((c) => columnName(facts.columns, c.index));
    if (exposed.length) notes.push(`Kept as they are, as you chose: ${exposed.join(", ")}.`);
    if (named("code").length) notes.push("The same value has the same code everywhere in this file, but not in other files.");
    if (left) notes.push(`${plural(left, "row")} left out, because ${left === 1 ? "its" : "their"} values don't line up with the headings and could show something you meant to hide.`);
    notes.push("Look through the file before you share it. These checks can't recognize everything, and details that are left can still identify someone.");
    notes.push(...conversionNotes(facts), ...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    const skipped = facts.rows - state.unevenRows - out.rows;
    if (skipped) notes.push(freeLimitNote(skipped));
    return {
      files: [{ name: `${baseName(fileName)}-masked.csv`, blob: out.finish(), rows: out.rows }],
      summary: { read: facts.rows, changed, removed: left, skipped: facts.rows - left - out.rows, written: out.rows, notes },
    };
  },
};
