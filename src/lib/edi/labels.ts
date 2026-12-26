/**
 * Plain-English labels for X12 segments and codes, written for this site. They explain what
 * a value is for in everyday words and are not the wording of the X12 standard, which is
 * licensed. Anything missing here is shown to the visitor exactly as it is in the file.
 */

type Codes = Record<string, string>;
/** A label, and how to read the value: a code list, a date, a time, or cents without a decimal point. */
type Field = string | [label: string, read: Codes | "date" | "time" | "cents"];
/** `pairs` marks where repeating "what kind of ID, then the ID" values start. */
export interface SegmentLabel {
  name: string;
  fields: Record<number, Field>;
  pairs?: number;
}

export const units: Codes = {
  EA: "each", CA: "case", CT: "carton", BX: "box", PK: "pack", PC: "piece", PR: "pair", DZ: "dozen", LB: "pound", KG: "kilogram",
  OZ: "ounce", GA: "gallon", FT: "foot", YD: "yard", MR: "meter", RL: "roll", ST: "set", UN: "unit", PL: "pallet", BG: "bag",
  HR: "hour", TN: "ton", GR: "gram", LT: "liter", SF: "square foot", IN: "inch", CM: "centimeter",
};

export const parties: Codes = {
  BT: "Bill to", ST: "Ship to", BY: "Buyer", SE: "Seller", SF: "Ship from", VN: "Vendor", SU: "Supplier", RE: "Send payment to", RI: "Send payment to",
  II: "Invoice sent by", PE: "Paid to", SO: "Sold to", MA: "Final recipient", BS: "Bill and ship to", Z7: "Mark for", CA: "Carrier", WH: "Warehouse",
  EN: "End user", BO: "Broker", MF: "Manufacturer", PR: "Payer", OB: "Ordered by", DA: "Delivery address",
};

export const itemIds: Codes = {
  UP: "UPC", UK: "GTIN-14", EN: "EAN", UA: "Case UPC", UI: "UPC (11 digits)", VN: "Vendor item no.", VP: "Vendor part no.", VC: "Vendor catalog no.", IN: "Buyer item no.",
  BP: "Buyer part no.", CB: "Buyer catalog no.", SK: "SKU", MG: "Manufacturer part no.", PI: "Buyer style or item no.", IT: "Buyer style no.", VA: "Vendor style no.", 
  CG: "Commodity group", ND: "NDC drug code", IB: "ISBN", LT: "Lot no.", SN: "Serial no.", BO: "Color", IZ: "Size", SM: "Size code", VE: "Vendor color", PD: "Item description",
};

const references: Codes = {
  DP: "Department", IA: "Vendor number", VR: "Vendor ID", PO: "Purchase order", CO: "Customer order", IV: "Seller invoice", BM: "Bill of lading", CN: "Carrier tracking or PRO number",
  CT: "Contract", PD: "Promotion", AH: "Agreement", MR: "Merchandise type", ZZ: "Reference both sides agreed on", VN: "Vendor order", OQ: "Order number", SI: "Shipment number",
  CR: "Customer reference", GT: "Tax registration", TJ: "Federal tax ID", PG: "Product group", ST: "Store", "2I": "Tracking number", "11": "Account", "12": "Billing account", 
  PR: "Price quote", LO: "Load plan", OP: "Original purchase order", IL: "Internal order", "19": "Division",
};

const dates: Codes = {
  "002": "Deliver on", "001": "Cancel after", "010": "Ship on", "011": "Shipped", "015": "Promotion starts", "017": "Estimated delivery", "035": "Delivered", "037": "Ship no earlier than", "038": "Ship no later than",
  "063": "Do not deliver after", "064": "Do not deliver before", "003": "Invoice date", "004": "Purchase order date", "067": "Delivery now scheduled for", "069": "Promised for delivery", "074": "Deliver by", "077": "Deliver the week of", "106": "Required by", "118": "Pickup requested", "007": "Effective", "150": "Service period starts", "151": "Service period ends", "186": "Invoice period starts", "187": "Invoice period ends",
};

const contacts: Codes = { BD: "Buyer's contact", OC: "Order contact", IC: "Information contact", AR: "Payment contact", AP: "Accounts payable", DC: "Delivery contact", SR: "Sales contact", CN: "General contact", RE: "Receiving contact", SD: "Shipping contact" };
const reach: Codes = { TE: "Phone", EM: "Email", FX: "Fax", UR: "Website", EX: "Extension", CP: "Mobile phone", WP: "Work phone", HP: "Home phone" };
const freight: Codes = { CC: "Buyer pays freight", PP: "Seller pays freight", PC: "Seller pays, then bills the buyer", TP: "Someone else pays freight", DF: "Set by both sides", PU: "Picked up" };
const idKinds: Codes = { "1": "D-U-N-S number", "9": "D-U-N-S number plus suffix", "92": "Number given by the buyer", "91": "Number given by the seller", UL: "Global location number (GLN)", ZZ: "Number both sides agreed on", "93": "Number given by the organization sending the file" };

export const charges: Codes = {
  C310: "Discount", D240: "Freight", H850: "Tax", A260: "Advertising allowance", D500: "Handling", F800: "Promotional allowance", F910: "Quantity discount", I530: "Volume discount", B950: "Damaged goods", E170: "Labeling", G821: "Shipping", H090: "Special handling", D980: "Insurance", I170: "Trade discount", G830: "Shipping and handling", C040: "Delivery", G740: "Service charge",
};

const taxes: Codes = { ST: "State or province sales tax", LS: "State and local sales tax", GS: "Goods and services tax", VA: "Value added tax", TX: "All taxes", CS: "City sales tax", CT: "County tax", LT: "Local sales tax", SP: "State or province tax", SU: "Sales and use tax" };

/** How the seller answers one line of an order. `took` is false when the seller won't ship it, and null while that's open. */
export const lineAnswers: Record<string, { text: string; asOrdered: boolean; took: boolean | null }> = {
  IA: { text: "Accepted", asOrdered: true, took: true },
  AC: { text: "Accepted and shipped", asOrdered: true, took: true },
  AR: { text: "Accepted and ready to ship", asOrdered: true, took: true },
  AA: { text: "Accepted, and passed to another location", asOrdered: true, took: true },
  IC: { text: "Accepted with changes", asOrdered: false, took: true },
  IP: { text: "Accepted at another price", asOrdered: false, took: true },
  IQ: { text: "Accepted in another quantity", asOrdered: false, took: true },
  DR: { text: "Accepted for another date", asOrdered: false, took: true },
  IS: { text: "Accepted with a substitute item", asOrdered: false, took: true },
  BP: { text: "Part ships now, and the rest later", asOrdered: false, took: true },
  IE: { text: "Accepted, price not settled yet", asOrdered: false, took: true },
  SP: { text: "Accepted, date not settled yet", asOrdered: false, took: true },
  IB: { text: "Out of stock, ships later", asOrdered: false, took: null },
  IH: { text: "On hold", asOrdered: false, took: null },
  IF: { text: "On hold, because the description isn’t complete", asOrdered: false, took: null },
  IW: { text: "On hold until a requirement is waived", asOrdered: false, took: null },
  IR: { text: "Rejected", asOrdered: false, took: false },
  ID: { text: "Removed", asOrdered: false, took: false },
  R1: { text: "Rejected: not part of the contract", asOrdered: false, took: false },
  R2: { text: "Rejected: item number not valid", asOrdered: false, took: false },
  R3: { text: "Rejected: unit not valid", asOrdered: false, took: false },
  R4: { text: "Rejected: contract item not available", asOrdered: false, took: false },
};

const orderAnswers: Codes = {
  AC: "Accepted with changes", AD: "Accepted as ordered, with the lines listed", AE: "Accepted, and only the exceptions are listed", AH: "On hold", AK: "Accepted as ordered", AP: "Accepted", AT: "Accepted",
  RD: "Rejected, with the lines listed", RF: "Rejected, and only the exceptions are listed", RJ: "Rejected", RO: "Rejected, with another offer",
};

/** What the documents in a group are, by the letters on its GS line. */
export const groupTypes: Codes = {
  PO: "Purchase orders (850)", PR: "Order acknowledgments (855)", PC: "Order changes (860)", SH: "Ship notices (856)", IN: "Invoices (810)", FA: "Acknowledgments (997)", RA: "Payment details (820)",
  SC: "Price lists (832)", IB: "Stock levels (846)", PD: "Sales and stock reports (852)", OW: "Warehouse shipping orders (940)", SW: "Warehouse shipping reports (945)", SM: "Truckload offers (204)",
};

export const documentTypes: Codes = {
  "850": "purchase order", "855": "order acknowledgment", "856": "ship notice", "810": "invoice", "860": "order change", "865": "answer to an order change", "820": "payment details", "832": "price list",
  "846": "stock levels", "852": "sales and stock report", "940": "warehouse shipping order", "945": "warehouse shipping report", "204": "truckload offer", "997": "acknowledgment",
};

const verdicts: Codes = { A: "Accepted", E: "Accepted, but with errors", P: "Partly accepted", R: "Rejected", M: "Rejected: failed a security check", W: "Rejected: failed a security check", X: "Rejected: could not be decrypted" };
const segmentErrors: Codes = {
  "1": "not a known segment", "2": "wasn’t expected here", "3": "is required, but missing", "4": "its group repeats too often", "5": "is used too often", "6": "doesn’t belong in this kind of document", "7": "is in the wrong place", "8": "has errors in its values",
};
const valueErrors: Codes = {
  "1": "is required, but missing", "2": "is needed because of another value, but missing", "3": "is one value too many", "4": "is too short", "5": "is too long", "6": "has a character that isn’t allowed", "7": "isn’t one of the allowed codes", "8": "isn’t a valid date", "9": "isn’t a valid time", "10": "can’t be used together with another value",
};
const documentErrors: Codes = {
  "1": "This type of document isn’t supported", "2": "The SE line at the end is missing", "3": "The control numbers on ST and SE differ", "4": "The number of segments on SE is wrong", "5": "Has errors in its segments", "6": "The document type on ST is missing or not valid", "7": "The control number on ST is missing or not valid", "23": "The control number was already used in this group",
};
const groupErrors: Codes = {
  "1": "this type of group isn’t supported", "2": "this X12 version isn’t supported", "3": "the GE line at the end is missing", "4": "the control numbers on GS and GE differ", "5": "the number of documents on GE is wrong", "6": "the control number isn’t valid",
};
const labelKinds: Codes = { GM: "Carton label number (SSCC-18)", CP: "Carrier’s package number", UC: "Shipping container code", AA: "Carton label number (SSCC-18)", W: "Pallet number", ZZ: "Number both sides agreed on" };
const levelKinds: Codes = { S: "Shipment", O: "Order", T: "Pallet", P: "Carton", I: "Item", E: "Trailer", K: "Kit" };

export const segments: Record<string, SegmentLabel> = {
  BAK: {
    name: "Reply basics",
    fields: { 1: ["Purpose", { "00": "Original", "01": "Cancellation", "04": "Change", "05": "Replacement", "06": "Confirmation", "07": "Duplicate" }], 2: ["Answer", orderAnswers], 3: "Order number", 4: ["Order date", "date"], 5: "Release number", 8: "Seller’s order number", 9: ["Reply date", "date"] },
  },
  ACK: { name: "Answer to the line", fields: { 1: ["Answer", Object.fromEntries(Object.entries(lineAnswers).map(([code, { text }]) => [code, text]))], 2: "Quantity", 3: ["Unit", units], 4: ["What happens", dates], 5: ["Date", "date"] }, pairs: 7 },
  BSN: {
    name: "Shipment basics",
    fields: {
      1: ["Purpose", { "00": "Original", "01": "Cancellation", "04": "Change", "05": "Replacement", "07": "Duplicate" }], 2: "Shipment number", 3: ["Notice date", "date"], 4: ["Notice time", "time"],
      5: ["Packing list order", { "0001": "Shipment, order, carton, item", "0002": "Shipment, order, item, carton", "0004": "Shipment, order, item" }],
    },
  },
  HL: { name: "Level of the packing list", fields: { 1: "Level number", 2: "Inside level", 3: ["Kind", levelKinds], 4: ["Has levels inside it", { "0": "No", "1": "Yes" }] } },
  PRF: { name: "Order this belongs to", fields: { 1: "Order number", 2: "Release number", 3: "Change number", 4: ["Order date", "date"] } },
  SN1: { name: "Quantity shipped", fields: { 1: "Line", 2: "Quantity shipped", 3: ["Unit", units], 4: "Shipped so far", 5: "Quantity ordered", 6: ["Ordered unit", units], 8: ["Line status", { AC: "Accepted and shipped", CC: "Complete", CP: "Partly shipped, now closed", PR: "Partly shipped, more to come", BP: "Partly shipped, more to come", IA: "Accepted" }] } },
  MAN: { name: "Label number", fields: { 1: ["Kind of number", labelKinds], 2: "Label number", 3: "Last number in a range", 4: ["Kind of number", labelKinds], 5: "Label number" } },
  AK1: { name: "Group being answered", fields: { 1: ["Documents in it", groupTypes], 2: "Group number", 3: "X12 version" } },
  AK2: { name: "Document being answered", fields: { 1: ["Type", documentTypes], 2: "Control number", 3: "Guide version" } },
  AK3: { name: "Problem in a segment", fields: { 1: "Segment", 2: "Position in the document", 3: "Loop", 4: ["Error", segmentErrors], 5: ["Error", segmentErrors], 6: ["Error", segmentErrors] } },
  AK4: { name: "Problem in a value", fields: { 1: "Position in the segment", 2: "X12 element number", 3: ["Error", valueErrors], 4: "Value received" } },
  AK5: { name: "Answer for the document", fields: { 1: ["Answer", verdicts], 2: ["Error", documentErrors], 3: ["Error", documentErrors], 4: ["Error", documentErrors], 5: ["Error", documentErrors], 6: ["Error", documentErrors] } },
  AK9: { name: "Answer for the group", fields: { 1: ["Answer for the group", verdicts], 2: "Documents sent", 3: "Documents received", 4: "Documents accepted", 5: ["Error", groupErrors], 6: ["Error", groupErrors], 7: ["Error", groupErrors], 8: ["Error", groupErrors], 9: ["Error", groupErrors] } },
  BEG: {
    name: "Order basics",
    fields: {
      1: ["Purpose", { "00": "Original order", "01": "Cancels an order", "04": "Changes an order", "05": "Replaces an order", "06": "Confirms an order", "07": "Duplicate" }],
      2: ["Order type", { SA: "Standalone order", NE: "New order", BK: "Blanket order", RL: "Release against a blanket order", DS: "Ship direct to the customer", KN: "Standard purchase order", OS: "Special order", RO: "Rush order", RE: "Reorder", CN: "Consigned order", SS: "Supply or service order" }],
      3: "Order number", 4: "Release number", 5: ["Order date", "date"], 6: "Contract number",
    },
  },
  BIG: {
    name: "Invoice basics",
    fields: {
      1: ["Invoice date", "date"], 2: "Invoice number", 3: ["Order date", "date"], 4: "Order number", 5: "Release number", 6: "Change number",
      7: ["Invoice type", { DI: "Standard invoice", CR: "Credit", CN: "Credit invoice", DR: "Debit", CI: "Combined invoice", PR: "Goods invoice", DO: "Drop shipment invoice", ME: "Memo" }],
      8: ["Purpose", { "00": "Original", "01": "Cancellation", "05": "Replacement", "07": "Duplicate" }],
    },
  },
  CUR: { name: "Currency", fields: { 1: ["Set by", parties], 2: "Currency", 3: "Exchange rate" } },
  REF: { name: "Reference number", fields: { 1: ["Kind", references], 2: "Number", 3: "Description" } },
  PER: { name: "Contact", fields: { 1: ["Role", contacts], 2: "Name", 3: ["Reach by", reach], 4: "Number or address", 5: ["Reach by", reach], 6: "Number or address", 7: ["Reach by", reach], 8: "Number or address" } },
  FOB: { name: "Freight", fields: { 1: ["Who pays", freight], 3: "Place" } },
  ITD: {
    name: "Payment terms",
    fields: {
      1: ["Kind of terms", { "01": "Basic", "02": "End of month", "05": "Discount not applicable", "08": "Basic discount", "14": "Agreed earlier", "12": "10 days after end of month", "03": "Fixed date" }],
      2: ["Days counted from", { "1": "Ship date", "2": "Delivery date", "3": "Invoice date", "15": "Receipt of goods", "4": "The date given here" }],
      3: "Discount percent", 4: ["Discount until", "date"], 5: "Discount days", 6: ["Payment due", "date"], 7: "Days until due", 8: ["Discount amount", "cents"], 12: "Description", 13: "Day of the month",
    },
  },
  DTM: { name: "Date", fields: { 1: ["What happens", dates], 2: ["Date", "date"], 3: ["Time", "time"] } },
  TD5: { name: "Shipping method", fields: { 2: ["Carrier ID kind", { "2": "Carrier code (SCAC)", "92": "Code given by the buyer", ZZ: "Code both sides agreed on" }], 3: "Carrier ID", 4: ["Way of shipping", { M: "Truck", A: "Air", R: "Rail", U: "Parcel", S: "Ocean", H: "Customer pickup", T: "Best way (shipper chooses)", LT: "Partial truckload", D: "Parcel post", ZZ: "Agreed by both sides", O: "Container ship" }], 5: "Route or service", 12: "Service level" } },
  TD1: { name: "Packages", fields: { 1: "Package type", 2: "Number of packages", 6: "Weight kind", 7: "Weight", 8: ["Weight unit", units] } },
  TD3: { name: "Trailer or container", fields: { 1: "Equipment type", 2: "Equipment prefix", 3: "Equipment number", 9: "Seal number" } },
  N9: { name: "Reference note", fields: { 1: ["Kind", references], 2: "Number", 3: "Description" } },
  MSG: { name: "Message", fields: { 1: "Text" } },
  MTX: { name: "Message", fields: { 2: "Text" } },
  NTE: { name: "Note", fields: { 1: "Kind", 2: "Text" } },
  N1: { name: "Company or place", fields: { 1: ["Role", parties], 2: "Name", 3: ["ID kind", idKinds], 4: "ID" } },
  N2: { name: "More of the name", fields: { 1: "Name", 2: "Name" } },
  N3: { name: "Street address", fields: { 1: "Street", 2: "Street, second line" } },
  N4: { name: "City and region", fields: { 1: "City", 2: "State or province", 3: "Postal code", 4: "Country" } },
  PO1: { name: "Ordered item", fields: { 1: "Line", 2: "Quantity", 3: ["Unit", units], 4: "Unit price", 5: ["Price is per", { PE: "each unit", HP: "100 units", TP: "1,000 units" }] }, pairs: 6 },
  IT1: { name: "Invoiced item", fields: { 1: "Line", 2: "Quantity", 3: ["Unit", units], 4: "Unit price", 5: ["Price is per", { PE: "each unit", HP: "100 units", TP: "1,000 units" }] }, pairs: 6 },
  LIN: { name: "Item numbers", fields: { 1: "Line" }, pairs: 2 },
  PID: { name: "Item description", fields: { 1: ["Written as", { F: "Free text", S: "Code", X: "Code and text" }], 4: "Description code", 5: "Description" } },
  PO4: { name: "Packing", fields: { 1: "Inner packs", 2: "Pack size", 3: ["Unit", units] } },
  CTP: { name: "Price details", fields: { 2: "Price kind", 3: "Unit price", 4: "Quantity", 5: ["Unit", units] } },
  SCH: { name: "Delivery schedule", fields: { 1: "Quantity", 2: ["Unit", units], 5: ["What happens", dates], 6: ["Date", "date"] } },
  SAC: { name: "Allowance or charge", fields: { 1: ["Kind", { A: "Allowance (taken off)", C: "Charge (added)", N: "Neither" }], 2: ["Reason", charges], 5: ["Amount", "cents"], 7: "Percent", 8: "Rate", 13: "Reference", 15: "Description" } },
  TXI: { name: "Tax", fields: { 1: ["Kind", taxes], 2: "Amount", 3: "Percent", 8: "Taxed amount" } },
  AMT: { name: "Amount", fields: { 1: ["Kind", { TT: "Order total", "1": "Line total" }], 2: "Amount" } },
  TDS: { name: "Invoice total", fields: { 1: ["Total due", "cents"], 2: ["Amount the discount applies to", "cents"], 3: ["Due if paid early", "cents"], 4: ["Early payment discount", "cents"] } },
  CAD: { name: "Carrier details", fields: { 1: ["Way of shipping", { M: "Truck", A: "Air", R: "Rail", U: "Parcel", LT: "Partial truckload" }], 4: "Carrier code", 5: "Route or service", 7: ["Reference kind", references], 8: "Reference" } },
  ISS: { name: "Shipment totals", fields: { 1: "Units shipped", 2: ["Unit", units], 3: "Weight", 4: ["Weight unit", units] } },
  CTT: { name: "Check totals", fields: { 1: "Number of lines", 2: "Sum of quantities" } },
};

export const knownDate = (value: string) => {
  const m = /^(\d{4}|\d{2})(\d{2})(\d{2})$/.exec(value);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return null;
  return `${m[1].length === 2 ? `20${m[1]}` : m[1]}-${m[2]}-${m[3]}`;
};

/** Amounts in some positions leave out the decimal point: 12345 means 123.45. */
export function fromCents(value: string) {
  const m = /^(-?)(\d+)$/.exec(value);
  if (!m) return value;
  const digits = m[2].padStart(3, "0");
  return `${m[1]}${digits.slice(0, -2).replace(/^0+(?=\d)/, "")}.${digits.slice(-2)}`;
}

export interface Reading {
  label: string;
  value: string;
  /** False when the code isn't in the lists above, so the visitor sees it as it was. */
  known: boolean;
  /** Which value of the segment this is, counting from 1. */
  position?: number;
}

/** A value of a segment without the spaces around it. */
export const at = (segment: { values: string[] }, index: number) => segment.values[index]?.trim() ?? "";
export const nameOf = (codes: Codes, code: string) => (Object.hasOwn(codes, code) ? codes[code] : code);
export const summarize = (readings: Reading[]) => readings.map((r) => `${r.label}: ${r.value}`).join(", ");

function read(field: Field, value: string): Reading {
  if (typeof field === "string") return { label: field, value, known: true };
  const [label, how] = field;
  if (how === "date") return { label, value: knownDate(value) ?? value, known: true };
  if (how === "time") return { label, value: /^\d{4}/.test(value) ? `${value.slice(0, 2)}:${value.slice(2, 4)}` : value, known: true };
  if (how === "cents") return { label, value: fromCents(value), known: true };
  return Object.hasOwn(how, value) ? { label, value: how[value], known: true } : { label, value, known: false };
}

/** Every value in a segment, in plain words where there are any. */
export function explain(tag: string, values: string[]): { name: string | null; readings: Reading[] } {
  const label = Object.hasOwn(segments, tag) ? segments[tag] : null;
  const readings: Reading[] = [];
  for (let i = 1; i < values.length; i++) {
    const value = values[i].trim();
    if (!value) continue;
    if (label?.pairs && i >= label.pairs) {
      // Pairs: what kind of ID, then the ID itself.
      const isKind = (i - label.pairs) % 2 === 0;
      if (isKind && values[i + 1]?.trim()) {
        const known = Object.hasOwn(itemIds, value);
        readings.push({ label: known ? itemIds[value] : value, value: values[i + 1].trim(), known });
        i++;
      } else readings.push({ label: `Value ${i}`, value, known: false });
      continue;
    }
    const field = label?.fields[i];
    readings.push(field ? { ...read(field, value), position: i } : { label: `Value ${i}`, value, known: false });
  }
  return { name: label?.name ?? null, readings };
}
