import { readDocument } from "../document";
import { explain, fromCents, parties, charges, units, type Reading, itemIds } from "../edi/labels";
import { describe, readX12, type Segment, type Transaction } from "../edi/x12";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { headings } from "./jsontable";
import { type Table, type TableCell, type TableOptions, workbookBlocked, writeTables } from "./tables";
import type { DocumentFacts, Tool } from "./types";
import { safeAsNumber } from "./zeros";

export type EdiType = "850" | "810";

export interface EdiReport {
  facts: DocumentFacts;
  delimiters: string[];
  documents: { number: string; lines: number }[];
  /** Documents of other types in the same file, by type. */
  others: { type: string; count: number }[];
  problems: string[];
  /** Segment names with no label here, and codes that are shown as they are. */
  unknownSegments: string[];
  unknownCodes: number;
  lines: number;
  /** Positions of documents whose totals don't agree. */
  mismatched: number[];
}

export interface EdiOptions extends TableOptions {
  /** The document on screen. */
  document: number;
  /** Adds a table with every segment. */
  everything: boolean;
}

export interface EdiParty {
  role: string;
  name: string;
  lines: string[];
  id: string;
}

export interface EdiLine {
  line: string;
  quantity: string;
  unit: string;
  price: string;
  /** Quantity times price, or empty when either is missing. */
  amount: string;
  ids: { label: string; value: string }[];
  description: string;
  /** Anything else said about the line. */
  more: string;
}

export interface EdiAdjustment {
  kind: string;
  reason: string;
  /** Positive when it adds to the total. */
  amount: string;
}

export interface EdiCheck {
  label: string;
  stated: string;
  found: string;
  agrees: boolean;
  note?: string;
}

export interface EdiDocument {
  number: string;
  facts: Reading[];
  parties: EdiParty[];
  lines: EdiLine[];
  adjustments: EdiAdjustment[];
  checks: EdiCheck[];
  currency: string;
}

export interface EdiPreview {
  document: EdiDocument;
  totalLines: number;
  segments: { raw: string; name: string | null; readings: Reading[] }[];
  totalSegments: number;
  rows: number;
  blocked: string | null;
}

interface Item extends EdiLine {
  part: { quantity: bigint | null; per: bigint };
}

interface Parsed extends Omit<EdiDocument, "lines"> {
  lines: Item[];
  source: Transaction;
}

interface EdiState {
  documents: Parsed[];
  rows: number;
}

/** Exact decimal arithmetic: amounts are whole numbers of 1/100,000,000. */
const SCALE = 8;
const ONE = 10n ** BigInt(SCALE);
export function decimal(text: string): bigint | null {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || (!m[2] && !m[3]) || (m[3]?.length ?? 0) > SCALE) return null;
  const value = BigInt(m[2] || "0") * ONE + BigInt((m[3] ?? "").padEnd(SCALE, "0") || "0");
  return m[1] === "-" ? -value : value;
}

/** Rounds to `places` decimals, half away from zero. */
const round = (value: bigint, places = 2) => {
  const unit = 10n ** BigInt(SCALE - places);
  const half = value < 0n ? -unit / 2n : unit / 2n;
  return ((value + half) / unit) * unit;
};

export function show(value: bigint, least = 2): string {
  const digits = (value < 0n ? -value : value).toString().padStart(SCALE + 1, "0");
  const fraction = digits.slice(-SCALE).replace(/0+$/, "").padEnd(least, "0");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -SCALE)}${fraction && `.${fraction}`}`;
}

const at = (segment: Segment, index: number) => segment.values[index]?.trim() ?? "";
const nameOf = (codes: Record<string, string>, code: string) => (Object.hasOwn(codes, code) ? codes[code] : code);
const summarize = (readings: Reading[]) => readings.map((r) => `${r.label}: ${r.value}`).join(", ");

function interpret(source: Transaction, type: EdiType): Parsed {
  const { segments } = source;
  const itemTag = type === "850" ? "PO1" : "IT1";
  const basics = segments.find((s) => s.tag === (type === "850" ? "BEG" : "BIG"));
  const facts: Reading[] = basics ? explain(basics.tag, basics.values).readings : [];
  const people: EdiParty[] = [];
  const lines: Item[] = [];
  const adjustments: (EdiAdjustment & { value: bigint | null; line: boolean })[] = [];
  let currency = "";
  let item: Item | null = null;
  let party: EdiParty | null = null;
  let totals: Segment | null = null;
  let counts: Segment | null = null;
  let stated: string | null = null;

  for (const segment of segments) {
    const { tag } = segment;
    const { name, readings } = explain(tag, segment.values);
    if (["CTT", "TDS"].includes(tag)) item = null;
    if (!["N2", "N3", "N4", "PER", "REF"].includes(tag)) party = null;
    switch (tag) {
      case "BEG":
      case "BIG":
        break;
      case itemTag: {
        const quantity = decimal(at(segment, 2));
        const price = decimal(at(segment, 4));
        const per = ({ HP: 100n, TP: 1000n } as Record<string, bigint>)[at(segment, 5)] ?? 1n;
        item = {
          line: at(segment, 1) || String(lines.length + 1),
          quantity: at(segment, 2),
          unit: nameOf(units, at(segment, 3)),
          price: at(segment, 4),
          amount: "",
          ids: [],
          description: "",
          more: per > 1n ? `Price is per ${per === 100n ? "100" : "1,000"} units` : "",
          part: { quantity, per },
        };
        if (quantity !== null && price !== null) item.amount = show((quantity * price) / (per * ONE));
        for (let i = 6; i < segment.values.length; i += 2)
          if (at(segment, i) && at(segment, i + 1)) item.ids.push({ label: nameOf(itemIds, at(segment, i)), value: at(segment, i + 1) });
        lines.push(item);
        break;
      }
      case "N1": {
        const id = at(segment, 4);
        party = { role: nameOf(parties, at(segment, 1)), name: at(segment, 2), lines: [], id };
        if (item) item.more = [item.more, `${party.role}: ${[party.name, id].filter(Boolean).join(", ")}`].filter(Boolean).join("; ");
        else people.push(party);
        break;
      }
      case "N2":
      case "N3":
      case "N4": {
        const text = tag === "N4" ? [at(segment, 1), [at(segment, 2), at(segment, 3)].filter(Boolean).join(" "), at(segment, 4)].filter(Boolean).join(", ") : [at(segment, 1), at(segment, 2)].filter(Boolean).join(", ");
        if (party && text) party.lines.push(text);
        break;
      }
      case "PID":
        if (item) item.description = [item.description, at(segment, 5) || at(segment, 4)].filter(Boolean).join(" ");
        else facts.push({ label: "Description", value: at(segment, 5) || at(segment, 4), known: true });
        break;
      case "CUR":
        currency = at(segment, 2);
        facts.push({ label: "Currency", value: currency, known: true });
        break;
      case "SAC": {
        const kind = at(segment, 1);
        const value = decimal(fromCents(at(segment, 5)));
        const sign = kind === "A" ? -1n : kind === "C" ? 1n : 0n;
        if (sign)
          adjustments.push({
            kind: kind === "A" ? "Allowance" : "Charge",
            reason: at(segment, 15) || nameOf(charges, at(segment, 2)) || "No reason given",
            amount: value === null ? "" : show(value * sign),
            value: value === null ? null : value * sign,
            line: item !== null,
          });
        if (item) item.more = [item.more, `${name}: ${summarize(readings)}`].filter(Boolean).join("; ");
        break;
      }
      case "TXI": {
        const value = decimal(at(segment, 2));
        // O marks a tax that is mentioned for information and isn't added.
        if (type === "810" && at(segment, 7) !== "O")
          adjustments.push({ kind: "Tax", reason: readings[0]?.value ?? "Tax", amount: value === null ? "" : show(value), value, line: item !== null });
        if (item) item.more = [item.more, `${name}: ${summarize(readings)}`].filter(Boolean).join("; ");
        break;
      }
      case "TDS":
        totals = segment;
        facts.push(...readings);
        break;
      case "CTT":
        counts = segment;
        break;
      case "AMT":
        if (!item || at(segment, 1) === "TT") {
          facts.push({ label: readings[0]?.value ?? "Amount", value: at(segment, 2), known: readings[0]?.known ?? false });
          if (at(segment, 1) === "TT") stated = at(segment, 2);
          break;
        }
        item.more = [item.more, `${name}: ${summarize(readings)}`].filter(Boolean).join("; ");
        break;
      case "REF":
      case "DTM":
      case "N9": {
        const kind = readings[0];
        const value = readings.slice(1).map((r) => r.value).join(" ");
        const reading = { label: kind?.value ?? tag, value, known: kind?.known ?? false };
        if (item) item.more = [item.more, `${reading.label}: ${value}`].filter(Boolean).join("; ");
        else if (party) party.lines.push(`${reading.label}: ${value}`);
        else facts.push(reading);
        break;
      }
      case "PER":
        if (item) item.more = [item.more, `${name}: ${summarize(readings)}`].filter(Boolean).join("; ");
        else if (party) party.lines.push(readings.slice(1).filter((r) => r.label !== "Reach by").map((r) => r.value).join(", "));
        else facts.push({ label: readings[0]?.value ?? "Contact", value: readings.slice(1).filter((r) => r.label !== "Reach by").map((r) => r.value).join(", "), known: true });
        break;
      default: {
        const text = readings.length ? summarize(readings) : segment.raw;
        if (item) item.more = [item.more, `${name ?? tag}: ${name === null ? segment.raw : text}`].filter(Boolean).join("; ");
        else if (name !== null) facts.push({ label: name, value: readings.length === 1 ? readings[0].value : text, known: true });
        else facts.push({ label: tag, value: segment.raw, known: false });
      }
    }
  }

  const checks: EdiCheck[] = [];
  if (counts) {
    const said = at(counts, 1);
    if (said) checks.push({ label: "Number of lines", stated: said, found: String(lines.length), agrees: Number(said) === lines.length });
    const sum = decimal(at(counts, 2));
    if (sum !== null && lines.every((l) => l.part.quantity !== null)) {
      const found = lines.reduce((total, l) => total + l.part.quantity!, 0n);
      checks.push({ label: "Sum of quantities", stated: show(sum, 0), found: show(found, 0), agrees: found === sum });
    }
  }
  const total = type === "810" ? (totals ? fromCents(at(totals, 1)) : null) : stated;
  if (total) {
    const said = decimal(total);
    const priced = lines.filter((l) => l.amount);
    const missing = lines.length - priced.length;
    const blank = adjustments.filter((a) => a.value === null).length;
    if (said !== null && priced.length) {
      const extra = adjustments.reduce((sum, a) => sum + (a.value ?? 0n), 0n);
      const exact = round(lines.reduce((sum, l) => sum + (l.amount ? decimal(l.amount)! : 0n), 0n) + extra);
      // Some systems round each line first, so that total is right too.
      const rounded = lines.reduce((sum, l) => sum + (l.amount ? round(decimal(l.amount)!) : 0n), 0n) + round(extra);
      const agrees = exact === said || rounded === said;
      checks.push({
        label: type === "810" ? "Invoice total" : "Order total",
        stated: show(said),
        found: show(agrees ? said : exact),
        agrees,
        ...((missing || blank) && { note: [missing && `${plural(missing, "line")} without a quantity or price`, blank && `${plural(blank, "allowance, charge, or tax", "allowances, charges, or taxes")} without an amount`].filter(Boolean).join(" and ") }),
      });
    }
  }
  const number = basics ? at(basics, type === "850" ? 3 : 2) : "";
  return { number: number || `Control number ${source.control}`, facts: facts.filter((f) => f.value), parties: people, lines, adjustments, checks, currency, source };
}

const numeric = (value: string): TableCell => (safeAsNumber(value) ? { number: value } : value);

/** Item numbers become columns, in the order they first appear. */
function linesTable(documents: Parsed[], numberLabel: string, max: number): Table {
  const labels = new Set<string>();
  for (const d of documents) for (const l of d.lines) for (const id of l.ids) labels.add(id.label);
  const ids = [...labels];
  const rows: TableCell[][] = [];
  for (const d of documents)
    for (const l of d.lines) {
      if (rows.length >= max) break;
      const own = ids.map((label) => l.ids.filter((id) => id.label === label).map((id) => id.value).join(", "));
      rows.push([d.number, l.line, numeric(l.quantity), l.unit, numeric(l.price), numeric(l.amount), l.description, ...own, l.more]);
    }
  return { name: "Lines", header: headings([numberLabel, "Line", "Quantity", "Unit", "Unit price", "Line amount", "Description", ...ids, "Other details"]), rows };
}

function makeTables(documents: Parsed[], type: EdiType, options: EdiOptions, max: number): Table[] {
  const numberLabel = type === "850" ? "Order number" : "Invoice number";
  const factLabels = new Set<string>();
  for (const d of documents) for (const f of d.facts) if (f.label !== numberLabel) factLabels.add(f.label);
  const labels = [...factLabels];
  const main: Table = {
    name: type === "850" ? "Orders" : "Invoices",
    header: headings([numberLabel, "From (ID)", "To (ID)", "Lines", ...labels, "Totals agree"]),
    rows: documents.map((d) => [
      d.number, d.source.sender, d.source.receiver, { number: String(d.lines.length) },
      ...labels.map((label) => d.facts.filter((f) => f.label === label).map((f) => f.value).join("; ")),
      !d.checks.length ? "Nothing to check" : d.checks.every((c) => c.agrees) ? "Yes" : "No",
    ]),
  };
  const tables = [main, linesTable(documents, numberLabel, max)];
  const addresses = documents.flatMap((d) => d.parties.map((p): TableCell[] => [d.number, p.role, p.name, p.id, p.lines.join("\n")]));
  if (addresses.length) tables.push({ name: "Addresses", header: [numberLabel, "Role", "Name", "ID", "Address and contacts"], rows: addresses });
  const extra = documents.flatMap((d) => d.adjustments.map((a): TableCell[] => [d.number, a.kind, a.reason, numeric(a.amount)]));
  if (extra.length) tables.push({ name: "Charges and taxes", header: [numberLabel, "Kind", "Reason", "Amount"], rows: extra });
  const checks = documents.flatMap((d) => d.checks.map((c): TableCell[] => [d.number, c.label, numeric(c.stated), numeric(c.found), c.agrees ? "Yes" : "No", c.note ?? ""]));
  if (checks.length) tables.push({ name: "Checks", header: [numberLabel, "What was checked", "File says", "Adds up to", "Agree", "Note"], rows: checks });
  if (options.everything)
    tables.push({
      name: "All segments",
      header: [numberLabel, "Position", "Segment", "Meaning", "In plain English", "Original"],
      rows: documents.flatMap((d) => d.source.segments.map((s): TableCell[] => {
        const { name, readings } = explain(s.tag, s.values);
        return [d.number, { number: String(s.position) }, s.tag, name ?? "Not known here", summarize(readings), s.raw];
      })),
    });
  return tables;
}

const rowsIn = (d: Parsed) => Math.max(1, d.lines.length);
const titles = { "850": "purchase order", "810": "invoice" };

export const edi = (type: EdiType): Tool<EdiState, EdiReport, EdiOptions, EdiPreview> => ({
  async analyze(blob, read, ctx) {
    const { text, encoding, encodingGuessed } = await readDocument(blob, read.encoding, ctx, "an EDI file");
    const { transactions, delimiters, problems } = await readX12(text, ctx);
    const wanted = transactions.filter((t) => t.type === type);
    const others = new Map<string, number>();
    for (const t of transactions) if (t.type !== type) others.set(t.type, (others.get(t.type) ?? 0) + 1);
    if (!wanted.length) {
      const other = type === "850" ? "810" : "850";
      throw new UserError(
        others.has(other)
          ? `This file holds ${plural(others.get(other)!, titles[other])} (type ${other}), not ${type === "850" ? "purchase orders" : "invoices"}. Use “Read an EDI ${other}” for it.`
          : transactions.length
            ? `This file has no document of type ${type}. This page reads ${type === "850" ? "purchase orders" : "invoices"} only.`
            : "This file has an envelope but no documents inside it.",
      );
    }
    const documents = wanted.map((t) => interpret(t, type));
    const unknown = new Set<string>();
    let unknownCodes = 0;
    for (const { segments } of wanted)
      for (const s of segments) {
        const { name, readings } = explain(s.tag, s.values);
        if (name === null) unknown.add(s.tag.slice(0, 5));
        else unknownCodes += readings.filter((r) => !r.known).length;
      }
    const lines = documents.reduce((sum, d) => sum + d.lines.length, 0);
    return {
      state: { documents, rows: documents.reduce((sum, d) => sum + rowsIn(d), 0) },
      report: {
        facts: { bytes: blob.size, about: plural(documents.length, titles[type]), encoding, encodingGuessed },
        delimiters: delimiters.map(describe),
        documents: documents.map((d) => ({ number: d.number.slice(0, 60), lines: d.lines.length })),
        others: [...others].map(([t, count]) => ({ type: t.slice(0, 5), count })),
        problems: problems.slice(0, 20),
        unknownSegments: [...unknown].slice(0, 20),
        unknownCodes,
        lines,
        mismatched: documents.flatMap((d, i) => (d.checks.some((c) => !c.agrees) ? [i] : [])),
      },
    };
  },

  preview({ documents, rows }, options) {
    const { source, lines, ...document } = documents[options.document] ?? documents[0];
    return {
      document: { ...document, lines: lines.slice(0, 50).map((l) => ({ line: l.line, quantity: l.quantity, unit: l.unit, price: l.price, amount: l.amount, ids: l.ids, description: l.description, more: l.more })) },
      totalLines: lines.length,
      segments: source.segments.slice(0, 60).map((s) => ({ raw: s.raw.slice(0, 500), ...explain(s.tag, s.values) })),
      totalSegments: source.segments.length,
      rows,
      blocked: options.format === "xlsx" ? workbookBlocked([{ rows: documents.reduce((sum, d) => sum + d.source.segments.length, 0), columns: options.everything ? 6 : 1 }, { rows, columns: 12 }]) : null,
    };
  },

  async run(_blob, { documents, rows }, { options, fileName, maxRows }, ctx) {
    const included: Parsed[] = [];
    let count = 0;
    for (const d of documents) {
      if (count >= maxRows) break;
      included.push(d);
      count = Math.min(maxRows, count + rowsIn(d));
    }
    const tables = makeTables(included, type, options, maxRows);
    const { files, notes } = await writeTables(tables, options, baseName(fileName), ctx);
    const written = tables[1].rows.length;
    const total = documents.reduce((sum, d) => sum + d.lines.length, 0);
    const mismatched = included.filter((d) => d.checks.some((c) => !c.agrees)).length;
    return {
      files,
      summary: {
        read: total, changed: 0, removed: 0, skipped: rows - count, written,
        counts: [[type === "850" ? "Orders written" : "Invoices written", included.length], ["Lines written", written], ["Lines left out", total - written]],
        notes: [
          options.everything ? "The “All segments” table holds every line of each document next to its original, including anything without a label here." : "The table with every original segment was left out, as you chose.",
          "Line amounts are worked out here, as quantity times unit price. They aren't in the file.",
          ...(mismatched ? [`${plural(mismatched, titles[type])} ${mismatched === 1 ? "has" : "have"} totals that don't agree. See the “Checks” table.`] : []),
          ...notes,
          ...(total > written ? [`${plural(total - written, "line")} not included because the free download stops at a set number of rows.`] : []),
        ],
      },
    };
  },
});
