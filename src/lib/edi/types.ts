import type { Reading } from "./labels";
import type { Transaction } from "./x12";

export type EdiType = "850" | "855" | "856" | "810" | "997";

interface TypeInfo {
  /** Fits "Found 2 ___s". */
  one: string;
  /** Fits "Show ___" and starts the heading of one document. */
  what: string;
  /** What identifies a document of this type. */
  number: string;
  /** Name of the table with one row for each document. */
  table: string;
  /** What one row of the lines table is. */
  line: string;
  /** Whether lines have a unit price. */
  priced: boolean;
}

export const ediTypes: Record<EdiType, TypeInfo> = {
  "850": { one: "purchase order", what: "Order", number: "Order number", table: "Orders", line: "line item", priced: true },
  "855": { one: "order acknowledgment", what: "Reply to order", number: "Order number", table: "Replies", line: "line item", priced: true },
  "856": { one: "ship notice", what: "Shipment", number: "Shipment number", table: "Shipments", line: "item line", priced: false },
  "810": { one: "invoice", what: "Invoice", number: "Invoice number", table: "Invoices", line: "line item", priced: true },
  "997": { one: "functional acknowledgment", what: "Acknowledgment of group", number: "Group number", table: "Acknowledgments", line: "document", priced: false },
};

export const isEdiType = (type: string): type is EdiType => Object.hasOwn(ediTypes, type);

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
  /** What only this type of document says about a line, such as its carton. */
  extra: Partial<Record<ExtraName, string>>;
  /** Anything else said about the line. */
  more: string;
}

/** In the order they are shown. */
const extraNames = ["Order number", "Pallet", "Carton", "Document type", "Control number", "Answer", "Confirmed", "What’s wrong"] as const;
type ExtraName = (typeof extraNames)[number];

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

/** Something to tell the visitor about a document, in a full sentence. */
export interface EdiNote {
  tone: "problem" | "care";
  text: string;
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

export interface Parsed extends EdiDocument {
  source: Transaction;
  notes: EdiNote[];
  /** What the document says as a whole, when it's an answer to something. */
  verdict: string | null;
  /** For a 997: how many documents it answers, and how that went. */
  answered?: { total: number; rejected: number; flawed: number };
}

export interface LineColumn {
  label: string;
  kind: "text" | "code" | "number" | "money";
  of(line: EdiLine): string;
}

/** The columns that a set of lines needs. Item numbers become columns, in the order they first appear. */
export function lineColumns(type: EdiType, lines: EdiLine[]): LineColumn[] {
  const labels = new Set<string>();
  const used = new Set<string>();
  for (const line of lines) {
    for (const id of line.ids) labels.add(id.label);
    for (const name in line.extra) used.add(name);
  }
  const extra = extraNames
    .filter((name) => used.has(name))
    .map((name): LineColumn => ({ label: name, kind: name === "Confirmed" ? "number" : ["Answer", "Document type", "What’s wrong"].includes(name) ? "text" : "code", of: (l) => l.extra[name] ?? "" }));
  if (type === "997") return extra;
  const { priced } = ediTypes[type];
  return [
    ...(type === "856" ? extra : []),
    { label: "Line", kind: "code", of: (l) => l.line },
    { label: "Quantity", kind: "number", of: (l) => l.quantity },
    { label: "Unit", kind: "text", of: (l) => l.unit },
    ...(priced ? [{ label: "Unit price", kind: "number", of: (l) => l.price }, { label: "Line amount", kind: "money", of: (l) => l.amount }] satisfies LineColumn[] : []),
    ...(type === "856" ? [] : extra),
    { label: "Description", kind: "text", of: (l) => l.description },
    ...[...labels].map((label): LineColumn => ({ label, kind: "code", of: (l) => l.ids.filter((id) => id.label === label).map((id) => id.value).join(", ") })),
    { label: "Other details", kind: "text", of: (l) => l.more },
  ];
}
