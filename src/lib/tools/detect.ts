import { limits } from "@/config/site";
import type { ToolId } from "@/config/tools";
import { type Context, detectEncoding } from "../csv/source";
import { readDocument } from "../document";
import { readX12 } from "../edi/x12";
import { UserError } from "../errors";
import { detectKind, withArticle } from "./base64";
import { columns } from "./columns";
import { type DateColumn, dates } from "./dates";
import { duplicates } from "./duplicates";
import { encoding } from "./encoding";
import { json } from "./json";
import { phase } from "./shared";
import { findColumns } from "./shopify";
import type { Field } from "./shopify-rules";
import { zeros } from "./zeros";

/** What a dropped file needs. */
export type Detected =
  /** `why` finishes the sentence "We opened this tool because ___." */
  | { found: "tool"; tool: ToolId; why: string }
  /** A readable CSV without a problem these tools know. */
  | { found: "nothing" }
  /** Several CSVs. Only the visitor knows if they belong together. */
  | { found: "several" };

type Kind = "csv" | "json" | "xml" | "edi" | "base64";

const HEAD = 65_536;

const byExtension: Record<string, Kind> = {
  json: "json", jsonl: "json", ndjson: "json", geojson: "json",
  xml: "xml", edi: "edi", x12: "edi", "850": "edi", "810": "edi", b64: "base64", base64: "base64",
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
  new UserError(`This is ${withArticle(name)}, which these tools can't fix. They read CSV, JSON, XML, Base64 text, and X12 EDI files.`);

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
 */
async function checkCsv(file: File, ctx: Context): Promise<Detected> {
  const open = (tool: ToolId, why: string): Detected => ({ found: "tool", tool, why });
  const step = (n: number) => phase(ctx, n / 5, (n + 1) / 5);

  const text = (await encoding.analyze(file, {}, step(0))).report;
  if (text.facts.rows > limits.excelDataRows) return open("split", "this file has more rows than Excel can open");
  if (text.garbledRows || text.lostRows) return open("encoding", "some letters in this file are garbled");
  if (text.accentRows && text.facts.encoding !== "utf-8") return open("encoding", "this file isn’t saved as UTF-8, so its accented letters can turn into strange characters");

  const shape = (await columns.analyze(file, {}, step(1))).report;
  if (shape.problemRows) return open("columns", "some rows don’t line up with the header");
  if (isShopify(text.facts.columns)) return open("shopify", "this looks like a Shopify product file");

  if ((await duplicates.analyze(file, {}, step(2))).report.duplicateRows) return open("duplicates", "some rows appear more than once");
  if ((await dates.analyze(file, {}, step(3))).report.columns.some(mixesFormats)) return open("dates", "a column mixes date formats");

  const excel = (await zeros.analyze(file, {}, step(4))).report;
  if (excel.riskyRows || excel.lostRows) return open("zeros", "Excel changes some of these values, such as leading zeros or long numbers");
  return { found: "nothing" };
}

async function checkEdi(file: File, ctx: Context): Promise<Detected> {
  const { text } = await readDocument(file, undefined, ctx, "an EDI file");
  const type = (await readX12(text, ctx)).transactions.find((t) => t.type === "850" || t.type === "810")?.type;
  if (!type) throw new UserError("This EDI file has no purchase order (850) or invoice (810), and those are the two types these tools read.");
  return type === "850"
    ? { found: "tool", tool: "edi850", why: "this file holds an EDI purchase order" }
    : { found: "tool", tool: "edi810", why: "this file holds an EDI invoice" };
}

async function checkJson(file: File, ctx: Context): Promise<Detected> {
  const { valid, problems } = (await json.analyze(file, {}, ctx)).report;
  // One value on each line is a common export format, and the table tool reads it.
  const linesOnly = Object.keys(problems).length === 1 && problems.lines !== undefined;
  return valid || linesOnly
    ? { found: "tool", tool: "jsontable", why: "this JSON is valid, so it’s ready to become a table" }
    : { found: "tool", tool: "json", why: "this JSON has an error in it" };
}

/** Finds the right tool for a file. With several, the first decides, unless they are all CSVs. */
export async function detect(files: File[], alike: boolean, ctx: Context): Promise<Detected> {
  const [file] = files;
  const kind = await kindOfFile(file, ctx);
  if (files.length > 1 && !alike && kind === "csv") {
    const kinds = await Promise.all(files.slice(1).map((other) => kindOfFile(other, ctx).catch(() => null)));
    if (kinds.every((other) => other === "csv")) return { found: "several" };
  }
  switch (kind) {
    case "json":
      return checkJson(file, ctx);
    case "edi":
      return checkEdi(file, ctx);
    case "xml":
      return { found: "tool", tool: "xml", why: "this is an XML file" };
    case "base64":
      return { found: "tool", tool: "base64", why: "this text looks like a file saved as Base64" };
    case "csv":
      return checkCsv(file, ctx);
  }
}
