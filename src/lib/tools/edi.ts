import { readDocument } from "../document";
import { tools } from "@/config/tools";
import { readAnswer, sayAnswered } from "../edi/answer";
import { decimal, ONE, round, show } from "../edi/decimal";
import { at, charges, explain, fromCents, itemIds, lineAnswers, nameOf, parties, type Reading, summarize, units } from "../edi/labels";
import { readShipment } from "../edi/shipment";
import { type EdiAdjustment, type EdiCheck, type EdiDocument, type EdiLine, type EdiNote, type EdiParty, type EdiType, ediTypes, isEdiType, lineColumns, type Parsed } from "../edi/types";
import { describe, readX12, type Segment, type Transaction } from "../edi/x12";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { headings } from "./jsontable";
import { type Table, type TableCell, type TableOptions, workbookBlocked, writeTables } from "./tables";
import type { DocumentFacts, Tool } from "./types";
import { safeAsNumber } from "./zeros";

export { decimal, show };
export type { EdiType };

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
  /** The main point in one sentence, for documents that answer something. */
  verdict: string | null;
  notes: EdiNote[];
  /** Positions of documents whose totals don't agree. */
  mismatched: number[];
}

export interface EdiOptions extends TableOptions {
  /** The document on screen. */
  document: number;
  /** Adds a table with every segment. */
  everything: boolean;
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

interface EdiState {
  documents: Parsed[];
  rows: number;
}

const add = (text: string, more: string) => [text, more].filter(Boolean).join("; ");

/** The tags that differ between an order, the answer to it, and an invoice. */
const shape = {
  "850": { basics: "BEG", number: 3, item: "PO1" },
  "855": { basics: "BAK", number: 3, item: "PO1" },
  "810": { basics: "BIG", number: 2, item: "IT1" },
} as const;

const interpret = (source: Transaction, type: EdiType): Parsed => (type === "856" ? readShipment(source) : type === "997" ? readAnswer(source) : readOrder(source, type));

/** Reads the documents that are a list of priced lines. */
function readOrder(source: Transaction, type: keyof typeof shape): Parsed {
  const { segments } = source;
  const { item: itemTag, basics: basicsTag, number: numberAt } = shape[type];
  const basics = segments.find((s) => s.tag === basicsTag);
  const answers = { taken: 0, changed: 0, refused: 0, open: 0 };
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
      case "BAK":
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
          extra: {},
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
      case "ACK": {
        if (!item) {
          facts.push({ label: name!, value: summarize(readings), known: true });
          break;
        }
        const answer = Object.hasOwn(lineAnswers, at(segment, 1)) ? lineAnswers[at(segment, 1)] : null;
        const amount = [at(segment, 2), nameOf(units, at(segment, 3))].filter(Boolean).join(" ");
        const when = readings.filter((r) => r.position === 4 || r.position === 5).map((r) => r.value).join(" ");
        item.extra.Answer = add(item.extra.Answer ?? "", [answer?.text ?? at(segment, 1), amount, when].filter(Boolean).join(", "));
        const others = readings.filter((r) => (r.position ?? 9) > 5);
        if (others.length) item.more = add(item.more, `${name}: ${summarize(others)}`);
        const quantity = decimal(at(segment, 2));
        if (answer?.took !== true) {
          if (answer) item.extra.Confirmed ??= "0";
        } else if (quantity !== null) item.extra.Confirmed = show((decimal(item.extra.Confirmed ?? "0") ?? 0n) + quantity, 0);
        if (!answer || answer.took === null) answers.open++;
        else if (!answer.took) answers.refused++;
        else if (!answer.asOrdered) answers.changed++;
        else answers.taken++;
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
  const number = basics ? at(basics, numberAt) : "";
  const { notes, verdict } = type === "855" ? judge(basics ? at(basics, 2) : "", lines, answers) : { notes: [], verdict: null };
  return { number: number || `Control number ${source.control}`, facts: facts.filter((f) => f.value), parties: people, lines, adjustments, checks, currency, source, notes, verdict };
}


/** What an 855 comes down to. The seller answers the whole order, and can answer each line too. */
function judge(code: string, lines: Item[], { changed, refused, open }: Record<"changed" | "refused" | "open", number>): Pick<Parsed, "notes" | "verdict"> {
  const notes: EdiNote[] = [];
  const many = (n: number, one: string, more: string) => `${plural(n, "answer")} ${n === 1 ? one : more}`;
  if (refused) notes.push({ tone: "problem", text: `${many(refused, "says", "say")} the seller won’t ship a line.` });
  if (open) notes.push({ tone: "care", text: `${many(open, "leaves", "leave")} a line out of stock, on hold, or marked with a code that isn’t on the list here.` });
  if (changed) notes.push({ tone: "care", text: `${many(changed, "accepts", "accept")} a line with a change, such as another quantity, price, or date.` });
  const short = lines.filter(({ part, extra }) => part.quantity !== null && extra.Confirmed !== undefined && decimal(extra.Confirmed)! < part.quantity).length;
  if (short) notes.push({ tone: "care", text: `${plural(short, "line")} ${short === 1 ? "is" : "are"} confirmed for less than the quantity on the line. Compare “Quantity” with “Confirmed”.` });
  const silent = lines.filter((l) => l.extra.Answer === undefined).length;
  if (silent && silent < lines.length) notes.push({ tone: "care", text: `${plural(silent, "line")} ${silent === 1 ? "has" : "have"} no answer of ${silent === 1 ? "its" : "their"} own.` });

  if (/^R[JDFO]$/.test(code)) return { notes, verdict: "The seller rejected this order." };
  if (lines.length && lines.every((l) => l.extra.Confirmed === "0") && refused && !open) return { notes, verdict: "The seller rejected every line of this order." };
  if (refused || open || changed || short || code === "AC") return { notes, verdict: "The seller didn’t accept this order exactly as it was." };
  return { notes, verdict: ["AD", "AK", "AP", "AT"].includes(code) || (lines.length && !silent) ? "The seller accepted this order." : null };
}

const numeric = (value: string): TableCell => (safeAsNumber(value) ? { number: value } : value);

function linesTable(documents: Parsed[], type: EdiType, max: number): Table {
  const columns = lineColumns(type, documents.flatMap((d) => d.lines));
  const rows: TableCell[][] = [];
  for (const d of documents)
    for (const l of d.lines) {
      if (rows.length >= max) break;
      rows.push([d.number, ...columns.map(({ kind, of }) => (kind === "number" || kind === "money" ? numeric(of(l)) : of(l)))]);
    }
  return { name: "Lines", header: headings([ediTypes[type].number, ...columns.map((c) => c.label)]), rows };
}

function makeTables(documents: Parsed[], type: EdiType, options: EdiOptions, max: number): Table[] {
  const { number: numberLabel, table: name } = ediTypes[type];
  const factLabels = new Set<string>();
  for (const d of documents) for (const f of d.facts) if (f.label !== numberLabel) factLabels.add(f.label);
  const labels = [...factLabels];
  const main: Table = {
    name,
    header: headings([numberLabel, "From (ID)", "To (ID)", "Lines", ...labels, "Totals agree"]),
    rows: documents.map((d) => [
      d.number, d.source.sender, d.source.receiver, { number: String(d.lines.length) },
      ...labels.map((label) => d.facts.filter((f) => f.label === label).map((f) => f.value).join("; ")),
      !d.checks.length ? "Nothing to check" : d.checks.every((c) => c.agrees) ? "Yes" : "No",
    ]),
  };
  const tables = [main, linesTable(documents, type, max)];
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

export const edi = (type: EdiType): Tool<EdiState, EdiReport, EdiOptions, EdiPreview> => ({
  async analyze(blob, read, ctx) {
    const { text, encoding, encodingGuessed } = await readDocument(blob, read.encoding, ctx, "an EDI file");
    const { transactions, delimiters, problems } = await readX12(text, ctx);
    const wanted = transactions.filter((t) => t.type === type);
    const others = new Map<string, number>();
    for (const t of transactions) if (t.type !== type) others.set(t.type, (others.get(t.type) ?? 0) + 1);
    if (!wanted.length) {
      const other = transactions.map((t) => t.type).find(isEdiType);
      const own = `${ediTypes[type].one}s`;
      throw new UserError(
        other
          ? `This file holds ${plural(others.get(other)!, ediTypes[other].one)} (type ${other}), not ${own}. Use “${tools[`edi${other}`].short}” for it.`
          : transactions.length
            ? `This file has no document of type ${type}. This page reads ${own} only.`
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
        facts: { bytes: blob.size, about: plural(documents.length, ediTypes[type].one), encoding, encodingGuessed },
        delimiters: delimiters.map(describe),
        documents: documents.map((d) => ({ number: d.number.slice(0, 60), lines: d.lines.length })),
        others: [...others].map(([t, count]) => ({ type: t.slice(0, 5), count })),
        problems: problems.slice(0, 20),
        unknownSegments: [...unknown].slice(0, 20),
        unknownCodes,
        lines,
        verdict: type === "997" ? sayAnswered(documents.map((d) => d.answered)) : documents.length === 1 ? documents[0].verdict : null,
        notes: documents.flatMap((d) => d.notes.map(({ tone, text }) => ({ tone, text: documents.length > 1 ? `${ediTypes[type].what} ${d.number.slice(0, 60)}: ${text}` : text }))).slice(0, 20),
        mismatched: documents.flatMap((d, i) => (d.checks.some((c) => !c.agrees) ? [i] : [])),
      },
    };
  },

  preview({ documents, rows }, options) {
    const { source, lines, number, facts, parties, adjustments, checks, currency } = documents[options.document] ?? documents[0];
    return {
      document: { number, facts, parties, adjustments, checks, currency, lines: lines.slice(0, 50).map((l) => ({ line: l.line, quantity: l.quantity, unit: l.unit, price: l.price, amount: l.amount, ids: l.ids, description: l.description, extra: l.extra, more: l.more })) },
      totalLines: lines.length,
      segments: source.segments.slice(0, 60).map((s) => ({ raw: s.raw.slice(0, 500), ...explain(s.tag, s.values) })),
      totalSegments: source.segments.length,
      rows,
      blocked: options.format === "xlsx" ? workbookBlocked([{ rows: documents.reduce((sum, d) => sum + d.source.segments.length, 0), columns: options.everything ? 6 : 1 }, { rows, columns: 1 + lineColumns(type, documents.flatMap((d) => d.lines)).length }]) : null,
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
        counts: [[`${ediTypes[type].table} written`, included.length], ["Lines written", written], ["Lines left out", total - written]],
        notes: [
          options.everything ? "The “All segments” table holds every line of each document next to its original, including anything without a label here." : "The table with every original segment was left out, as you chose.",
          ...(ediTypes[type].priced ? ["Line amounts are worked out here, as quantity times unit price. They aren't in the file."] : []),
          ...(mismatched ? [`${plural(mismatched, ediTypes[type].one)} ${mismatched === 1 ? "has" : "have"} totals that don't agree. See the “Checks” table.`] : []),
          ...notes,
          ...(total > written ? [`${plural(total - written, "line")} not included because the free download stops at a set number of rows.`] : []),
        ],
      },
    };
  },
});
