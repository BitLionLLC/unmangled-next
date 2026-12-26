import { baseName, plural } from "../format";
import { detach, isFormulaLike, TextBlob } from "../csv/write";
import { conversionNotes, eachRow, formulaNotes, freeLimitNote, rowWriter, scan } from "./shared";
import { allowedValues, type Field, moneyFields, shopifyColumns, shopifyLimits, yesNoFields } from "./shopify-rules";
import type { FileFacts, Tool } from "./types";

/** Everything the checker can find in a row. `check` marks what Shopify's pages leave open. */
export const shopifyIssues = {
  shape: "error",
  noProduct: "error",
  noTitle: "error",
  twoTitles: "error",
  apart: "check",
  handle: "error",
  sameOptions: "error",
  noOptionName: "check",
  money: "error",
  unclearMoney: "error",
  noPrice: "check",
  yesNo: "error",
  notAllowed: "error",
  noStatus: "error",
  noDefault: "error",
  number: "error",
  image: "error",
  imageHttp: "check",
  tooManyImages: "error",
  tooLong: "error",
  tooMany: "error",
  giftCard: "check",
} as const satisfies Record<string, "error" | "check">;
export type ShopifyIssue = keyof typeof shopifyIssues;
export const issueNames = Object.keys(shopifyIssues) as ShopifyIssue[];

export interface ShopifyOptions {
  handles: boolean;
  money: boolean;
  /** What a lone comma before three digits means, as in 1,299. */
  comma: "leave" | "thousands" | "decimal";
  yesNo: boolean;
  defaults: boolean;
  status: "leave" | "draft" | "active";
  /** Correct headings that differ from Shopify's only in capital letters or spaces. */
  headings: boolean;
  exact: boolean;
}

export interface ShopifyReport {
  facts: FileFacts;
  products: number;
  /** Rows with at least one error, and rows with only things to check. */
  errorRows: number;
  checkRows: number;
  counts: Record<ShopifyIssue, number>;
  missingTitle: boolean;
  /** No handle column, although some products use several rows. */
  missingHandle: boolean;
  bothBarcodes: boolean;
  tooLarge: boolean;
  partialPackage: boolean;
  /** SKU or weight is present without the Option1 columns. */
  missingOptions: boolean;
  headings: { from: string; to: string }[];
  /** Columns this checker has no rule for. */
  unknown: string[];
  formulaRows: number;
}

export interface ShopifySample {
  issue: ShopifyIssue;
  line: number;
  column: string;
  before: string;
  /** The corrected value, or null when only the visitor can fix it. */
  after: string | null;
}

export interface ShopifyPreview {
  samples: Record<ShopifyIssue, ShopifySample[]>;
  addsHandles: boolean;
}

interface RawSample {
  line: number;
  field: Field | null;
  value: string;
}

interface ShopifyState {
  facts: FileFacts;
  at: Partial<Record<Field, number>>;
  headings: Map<number, string>;
  samples: Record<ShopifyIssue, RawSample[]>;
  /** Handles whose corrected form another product already uses. */
  unsafeHandles: Set<string>;
  missingHandle: boolean;
}

const SAMPLES = 25;
const HANDLE = /^[\p{L}\p{N}-]+$/u;
const PLAIN_MONEY = /^\d+(\.\d+)?$/;
const empty = <T>(make: () => T) => Object.fromEntries(issueNames.map((n) => [n, make()])) as Record<ShopifyIssue, T>;

/** Letters, numbers, and dashes, which is what Shopify allows in a handle. */
export const toHandle = (text: string) => text.trim().normalize("NFC").replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** A plain number, null if it isn't one, or "unclear" for values such as 1,299. */
export function readMoney(value: string, comma: ShopifyOptions["comma"] = "leave"): string | null {
  const text = value.trim().replace(/^(?:[A-Z]{3}(?=[\s\d])|[\p{Sc}]|[A-Z]{1,2}\$)\s*/u, "").replace(/\s*(?:[A-Z]{3}|\p{Sc})$/u, "").replace(/(?<=\d)[\s\u00a0\u202f'’](?=\d{3}(\D|$))/g, "");
  if (PLAIN_MONEY.test(text)) return text;
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(text) || /^\d{1,3}(,\d{3}){2,}$/.test(text)) return text.replaceAll(",", "");
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(text)) return text.replaceAll(".", "").replace(",", ".");
  if (/^\d+,\d{1,2}$/.test(text)) return text.replace(",", ".");
  if (/^\d{1,3},\d{3}$/.test(text)) return comma === "leave" ? "unclear" : text.replace(",", comma === "thousands" ? "" : ".");
  return null;
}

const yesNo = (value: string) => {
  const word = value.trim().toLowerCase();
  return ["yes", "y", "1"].includes(word) ? "TRUE" : ["no", "n", "0"].includes(word) ? "FALSE" : null;
};

const documentedDefault: Partial<Record<Field, string>> = { oversell: "deny", fulfillment: "manual" };

/** The corrected value for one finding, or null to leave it for the visitor. */
function repair(issue: ShopifyIssue, field: Field | null, value: string, options: ShopifyOptions, unsafe: Set<string>): string | null {
  if (issue === "handle") return options.handles && !unsafe.has(value) ? toHandle(value) || null : null;
  if (issue === "money") return options.money ? readMoney(value) : null;
  if (issue === "unclearMoney") return options.comma === "leave" ? null : readMoney(value, options.comma);
  if (issue === "yesNo") return options.yesNo ? yesNo(value) : null;
  if (issue === "noDefault") return options.defaults && field ? (documentedDefault[field] ?? null) : null;
  if (issue === "noStatus") return options.status === "leave" ? null : options.status;
  return null;
}

type Report = (issue: ShopifyIssue, field: Field | null, value: string) => void;

/** Checks that need only the row itself. Used for the diagnosis and again for the export. */
function checkRow(get: (field: Field) => string, has: (field: Field) => boolean, report: Report) {
  const title = get("title");
  const handle = get("handle");
  if (handle && !HANDLE.test(handle)) report("handle", "handle", handle);

  for (const field of moneyFields) {
    const value = get(field);
    if (!value || PLAIN_MONEY.test(value)) continue;
    report(readMoney(value) === "unclear" ? "unclearMoney" : "money", field, value);
  }
  const variant = ["sku", "option1", "option2", "option3"].some((f) => get(f as Field)) || title;
  if (variant && has("price") && !get("price")) report("noPrice", "price", "");

  for (const [name, values] of Object.entries(allowedValues)) {
    const field = name as Field;
    const value = get(field);
    if (!value || values.includes(value.toLowerCase())) continue;
    report(yesNoFields.includes(field) && yesNo(value) ? "yesNo" : "notAllowed", field, value);
  }
  const service = get("fulfillment");
  if (service && !/^(amazon_marketplace_web|[a-z0-9]+(-[a-z0-9]+)*)$/.test(service)) report("notAllowed", "fulfillment", service);
  if (title && has("status") && !get("status")) report("noStatus", "status", "");
  if (get("tracker").toLowerCase() === "shopify")
    for (const field of ["oversell", "fulfillment"] as const) if (has(field) && !get(field)) report("noDefault", field, "");
  if (get("giftCard").toLowerCase() === "true") report("giftCard", "giftCard", get("giftCard"));

  if (get("quantity") && !/^-?\d+$/.test(get("quantity"))) report("number", "quantity", get("quantity"));
  if (get("grams") && !/^\d+$/.test(get("grams"))) report("number", "grams", get("grams"));
  if (get("imagePosition") && !/^[1-9]\d*$/.test(get("imagePosition"))) report("number", "imagePosition", get("imagePosition"));

  for (const field of ["image", "variantImage"] as const) {
    const url = get(field);
    if (!url) continue;
    const name = url.split(/[?#]/)[0];
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+\/\S+$/i.test(url) || /_(thumb|small|medium)(\.\w+)?$/i.test(name) || /[,;|]\s*https?:/i.test(url)) report("image", field, url);
    else if (/^http:/i.test(url)) report("imageHttp", field, url);
  }

  for (const field of ["alt", "seoTitle", "seoDescription"] as const) {
    if (get(field).length > shopifyLimits[field]) report("tooLong", field, get(field));
  }
  if (get("barcode").split(";").length > shopifyLimits.barcodes) report("tooMany", "barcode", get("barcode"));
  if (get("tags").split(",").length > shopifyLimits.tags) report("tooMany", "tags", get("tags"));
}

interface Product {
  title: string;
  firstLine: number;
  lastRow: number;
  apart: boolean;
  options: Set<string>;
  optionName: boolean;
  optionLine: number;
  images: number;
}

/** Finds Shopify's columns by name. Headings are case-sensitive there, so near misses are corrected. */
export function findColumns(header: string[]) {
  const at: ShopifyState["at"] = {};
  const headings = new Map<number, string>();
  const unknown: string[] = [];
  let barcodes = 0;
  header.forEach((name, i) => {
    const plain = name.trim().toLowerCase().replace(/\s+/g, " ");
    const entry = Object.entries(shopifyColumns).find(([, names]) => names.some((n) => n.toLowerCase() === plain));
    if (!entry) return void unknown.push(name);
    const [field, names] = entry as [Field, readonly string[]];
    if (field === "barcode") barcodes++;
    at[field] ??= i;
    if (!names.includes(name)) headings.set(i, names.find((n) => n.toLowerCase() === plain)!);
  });
  return { at, headings, unknown, bothBarcodes: barcodes > 1 };
}

export const shopify: Tool<ShopifyState, ShopifyReport, ShopifyOptions, ShopifyPreview> = {
  async analyze(blob, read, ctx) {
    const counts = empty(() => 0);
    const samples = empty<RawSample[]>(() => []);
    const products = new Map<string, Product>();
    const handles = new Map<string, string>();
    const unsafeHandles = new Set<string>();
    /** Lines with a finding, and whether any of them is an error. */
    const lines = new Map<number, boolean>();
    let found: ReturnType<typeof findColumns> = { at: {}, headings: new Map(), unknown: [], bothBarcodes: false };
    let width = 0;
    let formulaRows = 0;
    let blankTitles = 0;
    let current: Product | undefined;

    const add = (issue: ShopifyIssue, line: number, field: Field | null, value: string) => {
      counts[issue]++;
      lines.set(line, lines.get(line) || shopifyIssues[issue] === "error");
      if (samples[issue].length < SAMPLES) samples[issue].push({ line, field, value: detach(value.slice(0, 300)) });
    };

    const { facts } = await scan(
      blob, read, ctx,
      ({ cells, line, flags }, row) => {
        const { at } = found;
        const has = (field: Field) => at[field] !== undefined;
        const get = (field: Field) => (at[field] === undefined ? "" : (cells[at[field]] ?? "").trim());
        if (cells.some(isFormulaLike)) formulaRows++;
        if (cells.length !== width || flags) add("shape", line, null, `${cells.length}`);
        checkRow(get, has, (issue, field, value) => add(issue, line, field, value));

        const title = get("title");
        const handle = get("handle");
        if (!title) blankTitles++;
        if (handle) {
          const fixed = toHandle(handle);
          const other = handles.get(fixed);
          if (other === undefined) handles.set(fixed, detach(handle));
          else if (other !== handle) unsafeHandles.add(detach(handle)).add(other);
        } else if (!title && (has("handle") || !current)) return add("noProduct", line, has("handle") ? "handle" : "title", "");

        // Without a handle, rows belong to the product above them.
        const key = handle || (title ? `\0${title}` : "");
        let product = key ? products.get(key) : current;
        if (!product) {
          product = { title: "", firstLine: line, lastRow: row, apart: false, options: new Set(), optionName: false, optionLine: 0, images: 0 };
          products.set(detach(key), product);
        } else if (handle && row > product.lastRow + 1 && !product.apart) {
          product.apart = true;
          add("apart", line, "handle", handle);
        }
        current = product;
        product.lastRow = row;
        if (title && product.title && title !== product.title) add("twoTitles", line, "title", title);
        product.title ||= detach(title);
        if (get("image") && ++product.images === shopifyLimits.images + 1) add("tooManyImages", line, "image", get("image"));
        if (get("option1Name")) product.optionName = true;
        const options = (["option1", "option2", "option3"] as const).map(get);
        if (options.some(Boolean)) {
          product.optionLine ||= line;
          const combination = detach(options.join("\0"));
          if (product.options.has(combination)) add("sameOptions", line, "option1", options.filter(Boolean).join(" / "));
          product.options.add(combination);
        }
      },
      (header) => {
        found = findColumns(header);
        width = header.length;
      },
    );
    const { at } = found;
    for (const [key, product] of products) {
      if (!product.title && at.title !== undefined) add("noTitle", product.firstLine, "handle", key);
      if (product.optionLine && !product.optionName && at.option1Name !== undefined) add("noOptionName", product.optionLine, "option1Name", "");
    }

    const packed = (["packedLength", "packedWidth", "packedHeight", "packedUnit"] as const).filter((f) => at[f] !== undefined).length;
    const missingHandle = at.handle === undefined && at.title !== undefined && (blankTitles > 0 || [...products.values()].some((p) => p.options.size > 1));
    const errorRows = [...lines.values()].filter(Boolean).length;
    return {
      state: { facts, at, headings: found.headings, samples, unsafeHandles, missingHandle },
      report: {
        facts,
        products: products.size,
        errorRows,
        checkRows: lines.size - errorRows,
        counts,
        missingTitle: at.title === undefined,
        missingHandle,
        bothBarcodes: found.bothBarcodes,
        tooLarge: blob.size > shopifyLimits.fileBytes,
        partialPackage: packed > 0 && packed < 4,
        missingOptions: (at.sku !== undefined || at.grams !== undefined) && (at.option1Name === undefined || at.option1 === undefined),
        headings: [...found.headings].map(([i, to]) => ({ from: facts.columns[i], to })),
        unknown: found.unknown.filter((name) => name.trim()),
        formulaRows,
      },
    };
  },

  preview(state, options) {
    const samples = empty<ShopifySample[]>(() => []);
    for (const issue of issueNames)
      samples[issue] = state.samples[issue].map(({ line, field, value }) => ({
        issue, line,
        column: field ? (state.facts.columns[state.at[field] ?? -1] ?? "") : "",
        before: value,
        after: repair(issue, field, value, options, state.unsafeHandles),
      }));
    return { samples, addsHandles: state.missingHandle && options.handles };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, at } = state;
    const writer = rowWriter(",", options.exact);
    // Shopify asks for commas, UTF-8, and plain line feeds.
    const out = new TextBlob(false);
    const addHandles = state.missingHandle && options.handles;
    const header = facts.columns.map((name, i) => (options.headings && state.headings.get(i)) || name);
    out.write(writer.row(addHandles ? ["URL handle", ...header] : header) + "\n");
    writer.formulas = 0;
    let changed = 0;
    let handle = "";
    const fixes = new Map<ShopifyIssue, number>();
    const left = new Map<ShopifyIssue, number>();
    await eachRow(blob, facts, ctx, ({ cells }) => {
      if (out.rows >= maxRows) return false;
      const has = (field: Field) => at[field] !== undefined;
      const get = (field: Field) => (at[field] === undefined ? "" : (cells[at[field]] ?? "").trim());
      const next = [...cells];
      let fixed = addHandles;
      checkRow(get, has, (issue, field, value) => {
        const after = repair(issue, field, value, options, state.unsafeHandles);
        const tally = after === null ? left : fixes;
        tally.set(issue, (tally.get(issue) ?? 0) + 1);
        if (after === null || !field) return;
        while (next.length <= at[field]!) next.push("");
        next[at[field]!] = after;
        fixed = true;
      });
      if (addHandles) {
        if (get("title")) handle = toHandle(get("title")).toLowerCase();
        next.unshift(handle);
      }
      const before = writer.formulas;
      out.write(writer.row(next) + "\n");
      out.rows++;
      if (fixed || writer.formulas > before) changed++;
    });

    const notes = conversionNotes(facts);
    if (facts.delimiter !== ",") notes.push("Values are now separated by commas, as Shopify requires.");
    if (options.headings && state.headings.size) notes.push(`${plural(state.headings.size, "heading")} corrected to match Shopify's spelling.`);
    if (addHandles) notes.push("A URL handle column was added, made from each product's title.");
    const total = (map: Map<ShopifyIssue, number>) => [...map.values()].reduce((a, b) => a + b, 0);
    if (total(fixes)) notes.push(`${plural(total(fixes), "value")} corrected.`);
    if (total(left)) notes.push(`${plural(total(left), "value")} still ${total(left) === 1 ? "needs" : "need"} your attention. Fix ${total(left) === 1 ? "it" : "them"} before you import.`);
    notes.push(...formulaNotes(writer.formulas, false));
    if (out.rows < facts.rows) notes.push(freeLimitNote(facts.rows - out.rows));
    return {
      files: [{ name: `${baseName(fileName)}-shopify.csv`, blob: out.finish(), rows: out.rows }],
      summary: { read: facts.rows, changed, removed: 0, skipped: facts.rows - out.rows, written: out.rows, notes },
    };
  },
};
