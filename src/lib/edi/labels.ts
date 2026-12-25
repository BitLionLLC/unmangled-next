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

export const segments: Record<string, SegmentLabel> = {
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
}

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
    readings.push(field ? read(field, value) : { label: `Value ${i}`, value, known: false });
  }
  return { name: label?.name ?? null, readings };
}
