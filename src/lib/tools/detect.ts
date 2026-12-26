import { limits } from "@/config/site";
import type { ToolId } from "@/config/tools";
import { looksLikeOfx } from "../bank/ofx";
import { planRead, readRecords, readSample, shareRecords } from "../csv/read";
import { type Context, detectEncoding } from "../csv/source";
import { readDocument } from "../document";
import { ediTypes, isEdiType } from "../edi/types";
import { readX12 } from "../edi/x12";
import { UserError } from "../errors";
import { createSheetReader, isWorkbook } from "../xlsx/workbook";
import { detectKind, withArticle } from "./base64";
import { columns, type ColumnsReport } from "./columns";
import { type DateColumn, dates, type DatesReport } from "./dates";
import { duplicates, type DuplicatesReport } from "./duplicates";
import { encoding, type EncodingReport } from "./encoding";
import { json } from "./json";
import { mixesNumbers, numbers, type NumbersReport } from "./numbers";
import { phase } from "./shared";
import { findColumns } from "./shopify";
import type { Field } from "./shopify-rules";
import type { Tool } from "./types";
import { zeros, type ZerosReport } from "./zeros";

/** What a dropped file needs. */
export type Detected =
  /** `why` finishes the sentence "We opened this tool because ___." */
  | { found: "tool"; tool: ToolId; why: string }
  /** A readable CSV without a problem these tools know. */
  | { found: "nothing" }
  /** Several CSVs. Only the visitor knows if they belong together. */
  | { found: "several" };

type Kind = "csv" | "json" | "xml" | "edi" | "base64" | "bank";

const HEAD = 65_536;

const byExtension: Record<string, Kind> = {
  json: "json", jsonl: "json", ndjson: "json", geojson: "json",
  xml: "xml", edi: "edi", x12: "edi", "850": "edi", "855": "edi", "856": "edi", "810": "edi", "997": "edi", b64: "base64", base64: "base64",
  ofx: "bank", qfx: "bank", qbo: "bank",
};

/** A one-column list can use only Base64's characters too, so the lines have to look machine-made. */
function looksBase64(text: string, complete: boolean): boolean {
  const start = text.trim();
  if (/^["'(]*(?:url\(\s*["']?)?data:[^,]{0,500};\s*base64\s*,/i.test(start)) return true;
  if (/^-----BEGIN [^-]+-----/.test(start) || /^content-transfer-encoding:\s*base64/im.test(start)) return true;
  const lines = start.split(/\r?\n/);
  if (!complete && lines.length > 1) lines.pop();
  if (!lines.every((line) => /^[A-Za-z0-9+/_-]+={0,2}$/.test(line)) || /^[\d-]+$/.test(lines[0])) return false;
  const width = lines[0].length;
  return width >= 40 && lines.every((line, i) => line.length === width || (i === lines.length - 1 && line.length < width));
}

async function kindOfFile(file: File, ctx: Context): Promise<Kind> {
  if (!file.size) throw new UserError("This file is empty.");
  const bytes = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  // Newer bank files are XML too, so they go first.
  if (looksLikeOfx(new TextDecoder().decode(bytes))) return "bank";
  const kind = detectKind(bytes, new Uint8Array(await file.slice(-HEAD).arrayBuffer()));
  if (kind.follow === "json" || kind.follow === "xml") return kind.follow;
  if (kind.name === "X12 EDI file") return "edi";

  const hint = byExtension[/\.([^.]+)$/.exec(file.name)?.[1].toLowerCase() ?? ""];
  if (kind.show === "text") {
    if (hint) return hint;
    if (kind.name === "SVG image" || kind.extension === "html") throw unreadable(kind.name);
    const text = new TextDecoder().decode(bytes);
    if (/^\s*UN[AB][+:]/.test(text)) return "edi";
    return kind.name === "plain text" && looksBase64(text, file.size <= HEAD) ? "base64" : "csv";
  }
  // Text can start with the same letters as a binary file, such as a heading "MZone".
  if (kind.name === "file of an unknown type" || (kind.extension !== "pdf" && isPlainText(bytes))) return hint ?? "csv";
  // Workbooks and PDFs have their own advice, which this throws.
  if (["xlsx", "xlsm", "doc", "zip", "pdf"].includes(kind.extension)) await detectEncoding(file.slice(0, 4096), ctx);
  throw unreadable(kind.name);
}

const unreadable = (name: string) =>
  new UserError(`This is ${withArticle(name)}, which these tools can't fix. They read CSV, Excel, JSON, XML, Base64 text, X12 EDI, and OFX bank files.`);

function isPlainText(bytes: Uint8Array) {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/** Fields no other shop's export is likely to have. */
const SHOPIFY_ONLY: Field[] = ["handle", "option1Name", "option1", "tracker", "oversell", "fulfillment", "grams", "compareAt"];
function isShopify(header: string[]) {
  const { at } = findColumns(header);
  return (at.title !== undefined || at.handle !== undefined) && SHOPIFY_ONLY.filter((field) => at[field] !== undefined).length >= 2;
}

/**
 * True when a column really uses more than one format. A column of 03/04/2026 is unclear
 * but consistent, and most files with dates have one, so that alone isn't a problem.
 */
export function mixesFormats({ forms, dayFirst, monthFirst }: DateColumn): boolean {
  const shapes = forms
    .map(({ form }) => form)
    .filter((form) => form !== "unreadable" && form !== "serial")
    .map((form) => form.replace(/^[dmn]([-/.])[dmn]\1/, "n$1n$1"));
  return new Set(shapes).size > 1 || (dayFirst > 0 && monthFirst > 0);
}

/**
 * Runs the tools' own checks, so this never disagrees with the tool it opens. Problems that
 * hide others come first: garbled text and shifted columns make every later check unreliable.
 * A sheet of a workbook has nothing left for Excel to change, so that check is left out.
 */
async function checkCsv(file: File, ctx: Context, isSheet: boolean): Promise<Detected> {
  const open = (tool: ToolId, why: string): Detected => ({ found: "tool", tool, why });

  const plan = await planRead(file, isSheet ? { delimiter: "," } : {}, phase(ctx, 0, 0.2));
  const [header] = await readSample(file, plan);
  // The columns tool reads a heading with a broken quote differently, so then each reads for itself.
  const share = header?.flags === 0 && header.lineCount === 1;
  const reading: Context = phase(ctx, 0.2, 1);
  const streams = share ? shareRecords(readRecords(file, plan, reading), 6) : [];
  let turn = 0;
  const check = async <R>(tool: Tool<unknown, R, never, unknown>): Promise<R> => {
    const records = streams[turn++];
    const mine: Context = { isCancelled: ctx.isCancelled, progress: share ? () => {} : reading.progress, shared: { plan, records } };
    return (await tool.analyze(file, {}, mine)).report;
  };
  const results = await Promise.allSettled([check(encoding), check(columns), check(duplicates), check(dates), check(zeros), check(numbers)] as const);
  // In order, so a file that can't be read gives the message of the first check.
  for (const result of results) if (result.status === "rejected") throw result.reason;
  const [text, shape, repeats, dated, excel, amounts] = results.map((r) => (r as PromiseFulfilledResult<unknown>).value) as [EncodingReport, ColumnsReport, DuplicatesReport, DatesReport, ZerosReport, NumbersReport];

  if (text.facts.rows > limits.excelDataRows) return open("split", "this file has more rows than Excel can open");
  if (text.garbledRows || text.lostRows) return open("encoding", "some letters in this file are garbled");
  if (text.accentRows && text.facts.encoding !== "utf-8") return open("encoding", "this file isn’t saved as UTF-8, so its accented letters can turn into strange characters");
  if (shape.problemRows) return open("columns", "some rows don’t line up with the header");
  if (isShopify(text.facts.columns)) return open("shopify", "this looks like a Shopify product file");
  if (repeats.duplicateRows) return open("duplicates", "some rows appear more than once");
  if (dated.columns.some(mixesFormats)) return open("dates", "a column mixes date formats");
  if (amounts.columns.some(mixesNumbers)) return open("numbers", "a column mixes ways of writing numbers");
  if (!isSheet && (excel.riskyRows || excel.lostRows)) return open("zeros", "Excel changes some of these values, such as leading zeros or long numbers");
  return { found: "nothing" };
}

async function checkEdi(file: File, ctx: Context): Promise<Detected> {
  const { text } = await readDocument(file, undefined, ctx, "an EDI file");
  const types = (await readX12(text, ctx)).transactions.map((t) => t.type).filter(isEdiType);
  // An acknowledgment is often sent along with something more interesting.
  const type = types.find((t) => t !== "997") ?? types[0];
  if (!type) throw new UserError("This EDI file has none of the documents these tools read: orders (850), order acknowledgments (855), ship notices (856), invoices (810), and functional acknowledgments (997).");
  return { found: "tool", tool: `edi${type}`, why: `this file holds an EDI ${ediTypes[type].one}` };
}

async function checkJson(file: File, ctx: Context): Promise<Detected> {
  const { valid, problems } = (await json.analyze(file, {}, ctx)).report;
  // One value on each line is a common export format, and the table tool reads it.
  const linesOnly = Object.keys(problems).length === 1 && problems.lines !== undefined;
  return valid || linesOnly
    ? { found: "tool", tool: "jsontable", why: "this JSON is valid, so it’s ready to become a table" }
    : { found: "tool", tool: "json", why: "this JSON has an error in it" };
}

/** Finds the right tool for a file. With several, the first decides, unless they are all tables. */
export async function detect(files: File[], alike: boolean, ctx: Context, openSheet = createSheetReader()): Promise<Detected> {
  const [file] = files;
  const kindOf = async (one: File): Promise<Kind | "sheet"> => ((await isWorkbook(one, ctx)) ? "sheet" : kindOfFile(one, ctx));
  const isTable = (kind: Kind | "sheet" | null) => kind === "csv" || kind === "sheet";
  // Gives the reason when a workbook can't be read, such as an .xlsb file.
  const first = files.length === 1 || alike ? await openSheet(file, undefined, phase(ctx, 0, 0.5)) : null;
  const kind = first ? "sheet" : await kindOf(file);
  if (files.length > 1 && !alike && isTable(kind)) {
    const kinds = await Promise.all(files.slice(1).map((other) => kindOf(other).catch(() => null)));
    if (kinds.every(isTable)) return { found: "several" };
  }
  switch (kind) {
    case "json":
      return checkJson(file, ctx);
    case "edi":
      return checkEdi(file, ctx);
    case "xml":
      return { found: "tool", tool: "xml", why: "this is an XML file" };
    case "bank":
      return { found: "tool", tool: "bank", why: "this is a file from a bank" };
    case "base64":
      return { found: "tool", tool: "base64", why: "this text looks like a file saved as Base64" };
    case "sheet":
      return checkCsv((first ?? (await openSheet(file, undefined, phase(ctx, 0, 0.5))))!.file, phase(ctx, 0.5, 1), true);
    case "csv":
      return checkCsv(file, ctx, false);
  }
}
