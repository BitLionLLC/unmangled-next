import { SAXParser } from "sax";
import { limits } from "@/config/site";
import { compactKey } from "../csv/keys";
import type { Context } from "../csv/source";
import { csvCell, TextBlob } from "../csv/write";
import { UserError } from "../errors";
import { formatBytes } from "../format";
import { type NumberKind, kindOfFormat, writeValue } from "./values";
import { type Archive, damaged, openZip, readEntry } from "./zip";

/** Which sheet of a workbook was read. */
export interface SheetChoice {
  /** Every sheet with a table on it. */
  sheets: string[];
  sheet: string;
}

export interface OpenedSheet extends SheetChoice {
  /** The sheet as a CSV: UTF-8, with commas. It keeps the workbook's name. */
  file: File;
}

interface Workbook {
  blob: Blob;
  zip: Archive;
  sheets: { name: string; path: string; hidden: boolean }[];
  /** Paths of the two shared parts, when there are any. */
  strings: string | null;
  styles: string | null;
  from1904: boolean;
}

interface Handlers {
  open?(name: string, attributes: Record<string, string>): void;
  text?(text: string): void;
  close?(name: string): void;
}

/** Some programs put a prefix on every tag, as in <x:row>. */
const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Reads one XML part. `stop` ends it early. */
async function readXml(book: Pick<Workbook, "blob" | "zip">, path: string, ctx: Context, handlers: Handlers, stop = () => false) {
  const entry = book.zip.entries.get(path);
  if (!entry) throw damaged();
  const sax = new SAXParser(true, { strictEntities: true, position: false });
  let failed = false;
  sax.onerror = () => void (failed = true);
  sax.onopentag = (tag) => handlers.open?.(local(tag.name), tag.attributes as Record<string, string>);
  sax.ontext = sax.oncdata = (text) => handlers.text?.(text);
  sax.onclosetag = (name) => handlers.close?.(local(name));
  for await (const part of readEntry(book.blob, entry, ctx, limits.workbookBytes)) {
    sax.write(part);
    if (failed) throw damaged();
    if (stop()) return;
  }
  sax.close();
  if (failed) throw damaged();
}

/** Links between parts are written relative to the folder of the part that holds them. */
function resolve(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

async function links(book: Pick<Workbook, "blob" | "zip">, path: string, ctx: Context) {
  const found: { id: string; type: string; path: string }[] = [];
  const at = path.lastIndexOf("/") + 1;
  const rels = `${path.slice(0, at)}_rels/${path.slice(at)}.rels`;
  if (book.zip.entries.has(rels))
    await readXml(book, rels, ctx, {
      open(name, a) {
        if (name === "Relationship" && a.TargetMode !== "External") found.push({ id: a.Id, type: (a.Type ?? "").split("/").at(-1)!, path: resolve(path, a.Target ?? "") });
      },
    });
  return found;
}

/** Looks inside a file that starts like a ZIP. Null when it isn't an Excel workbook. */
async function openWorkbook(blob: Blob, ctx: Context): Promise<Workbook | null> {
  const zip = await openZip(blob);
  if (!zip) return null;
  const { entries } = zip;
  if (entries.has("xl/workbook.bin")) throw new UserError("This is a binary Excel workbook (.xlsb). Open it in Excel and save it as .xlsx first.");
  if (entries.has("content.xml") && entries.has("mimetype")) throw new UserError("This is an OpenDocument file, such as .ods. Open it and save it as .xlsx or CSV first.");
  const quiet: Context = { isCancelled: ctx.isCancelled, progress: () => {} };
  const main = (await links({ blob, zip }, "", quiet)).find((link) => link.type === "officeDocument")?.path ?? "xl/workbook.xml";
  // Word and PowerPoint files are built the same way.
  if (!entries.has(main) || !/workbook[^/]*\.xml$/i.test(main)) return null;
  const parts = await links({ blob, zip }, main, quiet);
  const sheets: Workbook["sheets"] = [];
  let from1904 = false;
  await readXml({ blob, zip }, main, quiet, {
    open(name, a) {
      if (name === "workbookPr") from1904 = a.date1904 === "1" || a.date1904 === "true";
      if (name !== "sheet") return;
      const id = Object.entries(a).find(([key]) => key.includes(":") && local(key) === "id")?.[1];
      // Charts can be sheets too, but they hold no rows.
      const part = parts.find((link) => link.id === id && link.type === "worksheet");
      if (part) sheets.push({ name: a.name ?? `Sheet ${sheets.length + 1}`, path: part.path, hidden: (a.state ?? "visible") !== "visible" });
    },
  });
  const shared = (type: string) => parts.find((link) => link.type === type && entries.has(link.path))?.path ?? null;
  return { blob, zip, sheets, strings: shared("sharedStrings"), styles: shared("styles"), from1904 };
}

/** How many rows on a sheet hold a value, up to 2, which is a heading and a row. */
async function filledRows(book: Workbook, path: string, ctx: Context) {
  let rows = 0;
  let filled = false;
  let inValue = false;
  await readXml(book, path, { isCancelled: ctx.isCancelled, progress: () => {} }, {
    open(name) {
      if (name === "row") filled = false;
      inValue = name === "v" || name === "t";
    },
    text(text) {
      if (filled || !inValue || !text.trim()) return;
      filled = true;
      rows++;
    },
    close: () => void (inValue = false),
  }, () => rows > 1);
  return Math.min(rows, 2);
}

/** Characters XML can't hold are written as _x000D_ and so on. */
const unescape = (text: string) => (text.includes("_x") ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, code: string) => String.fromCharCode(parseInt(code, 16))) : text);

async function readStrings(book: Workbook, ctx: Context): Promise<string[]> {
  const strings: string[] = [];
  if (!book.strings) return strings;
  let text = "";
  let inText = false;
  let reading = false;
  await readXml(book, book.strings, ctx, {
    open(name) {
      if (name === "si") text = "";
      // How to pronounce Japanese text is stored beside it, and isn't part of the value.
      else if (name === "rPh") reading = true;
      else if (name === "t") inText = !reading;
    },
    text: (part) => void (inText && (text += part)),
    close(name) {
      if (name === "si") strings.push(unescape(text));
      else if (name === "rPh") reading = false;
      else if (name === "t") inText = false;
    },
  });
  return strings;
}

async function readStyles(book: Workbook, ctx: Context): Promise<NumberKind[]> {
  const kinds: NumberKind[] = [];
  if (!book.styles) return kinds;
  const codes = new Map<number, string>();
  let inCells = false;
  await readXml(book, book.styles, ctx, {
    open(name, a) {
      if (name === "numFmt") codes.set(Number(a.numFmtId), a.formatCode ?? "");
      else if (name === "cellXfs") inCells = true;
      else if (name === "xf" && inCells) kinds.push(kindOfFormat(Number(a.numFmtId ?? 0), codes.get(Number(a.numFmtId))));
    },
    close: (name) => void (name === "cellXfs" && (inCells = false)),
  });
  return kinds;
}

/** "BC12" is column 54, counting from 0. */
function columnOf(ref: string): number {
  let column = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i) & 0xdf;
    if (code < 65 || code > 90) break;
    column = column * 26 + code - 64;
  }
  return column - 1;
}

/** Writes a sheet as a CSV in which every line is as wide as the widest, as they are in Excel. */
async function toCsv(book: Workbook, path: string, ctx: Context): Promise<Blob> {
  const part = (from: number, to: number): Context => ({ isCancelled: ctx.isCancelled, progress: (done, total) => ctx.progress(from + (to - from) * (total ? done / total : 1), 1) });
  const kinds = await readStyles(book, part(0, 0));
  const strings = await readStrings(book, part(0, 0.3));
  const lines: string[] = [];
  const widths: number[] = [];
  let widest = 0;
  let cells: string[] = [];
  let column = -1;
  let type = "n";
  let kind: NumberKind | undefined;
  let value = "";
  let reading = false;
  let phonetic = false;

  const put = () => {
    let text = value;
    if (type === "s") text = strings[Number(value)] ?? "";
    else if (type === "b") text = value === "1" || value === "true" ? "TRUE" : value ? "FALSE" : "";
    else if (type === "n" && value.trim()) {
      const number = Number(value);
      if (Number.isFinite(number)) text = writeValue(number, kind ?? { as: "number" }, book.from1904);
    } else if (type === "d") text = value.replace(/T00:00:00(\.0+)?Z?$/, "").replace("T", " ");
    else if (type !== "e") text = unescape(value);
    if (text === "" || column < 0 || column >= limits.excelColumns) return;
    while (cells.length < column) cells.push("");
    cells[column] = text;
  };
  await readXml(book, path, part(0.3, 0.95), {
    open(name, a) {
      if (name === "row") {
        cells = [];
        column = -1;
        // Empty rows are left out of the file. Lines keep Excel's row numbers this way.
        const row = Math.min(Number(a.r) || lines.length + 1, limits.excelDataRows + 1);
        while (lines.length < row - 1) {
          lines.push("");
          widths.push(0);
        }
      } else if (name === "c") {
        column = a.r ? columnOf(a.r) : column + 1;
        type = a.t ?? "n";
        kind = kinds[Number(a.s ?? 0)];
        value = "";
      } else if (name === "rPh") phonetic = true;
      else if (name === "v" || name === "t") reading = !phonetic;
    },
    text: (text) => void (reading && (value += text)),
    close(name) {
      if (name === "v" || name === "t") reading = false;
      else if (name === "rPh") phonetic = false;
      else if (name === "c") put();
      else if (name === "row") {
        lines.push(cells.map((cell) => csvCell(cell, ",")).join(","));
        widths.push(cells.length);
        widest = Math.max(widest, cells.length);
      }
    },
  });
  while (lines.length && !widths[lines.length - 1]) lines.pop();
  // One stray value in the last column would make every row 16,384 cells wide.
  if (widths.reduce((sum, width) => sum + (width ? widest - width : 0), 0) > MOST_PADDING)
    throw new UserError(`The sheet has a value in column ${widest}, far to the right of the others. Delete it in Excel, save the workbook, and try again.`);
  const out = new TextBlob(false);
  lines.forEach((line, i) => out.write(widths[i] ? `${line}${",".repeat(widest - widths[i])}\n` : "\n"));
  ctx.progress(1, 1);
  return out.finish();
}

/** Empty cells that may be added to make rows equally wide. */
const MOST_PADDING = 300_000_000;

/** Whether a file is a workbook this can read. */
export const isWorkbook = async (file: Blob, ctx: Context) => (await openWorkbook(file, ctx).catch(() => null)) !== null;

/**
 * Turns Excel workbooks into CSVs, so that every CSV tool can read them. Remembers the last
 * ones, because each change of a setting reads the file again.
 */
export function createSheetReader() {
  const recent = new Map<string, OpenedSheet>();

  /** Null when the file isn't a workbook. Without a name, takes the first visible sheet with anything on it. */
  return async function openSheet(file: Blob, wanted: string | undefined, ctx: Context): Promise<OpenedSheet | null> {
    if ((await file.slice(0, 4).text()) !== "PK\x03\x04") return null;
    if (file.size > limits.workbookFileBytes)
      throw new UserError(`This workbook is ${formatBytes(file.size)}, and the limit is ${formatBytes(limits.workbookFileBytes)}. Save the sheet as a CSV and open that.`);
    const book = await openWorkbook(file, ctx);
    if (!book) return null;
    const id = compactKey(Array.from(book.zip.index, (byte) => String.fromCharCode(byte)).join("") + file.size);
    const name = file instanceof File ? file.name : "workbook.xlsx";
    const known = recent.get(`${id}/${name}/${wanted ?? ""}`);
    if (known) return known;

    const rows = new Map<Workbook["sheets"][number], number>();
    for (const sheet of book.sheets) rows.set(sheet, await filledRows(book, sheet.path, ctx));
    // Leaves out title pages with a single line, unless there is nothing else.
    const most = Math.max(...rows.values());
    const filled = most ? book.sheets.filter((sheet) => rows.get(sheet) === most) : [];
    if (!filled.length) throw new UserError("This workbook has no sheet with values in it.");
    const named = filled.find((sheet) => sheet.name === wanted);
    // Next month's file may name its only sheet differently.
    if (wanted !== undefined && !named && filled.length > 1) throw new UserError(`This workbook has no sheet named “${wanted}”, which the settings use.`);
    const sheet = named ?? filled.find((s) => !s.hidden) ?? filled[0];
    const csv = await toCsv(book, sheet.path, ctx);
    const opened = { file: new File([csv], name, { type: "text/csv" }), sheets: filled.map((s) => s.name), sheet: sheet.name };
    for (const asked of new Set([wanted ?? "", sheet.name])) recent.set(`${id}/${name}/${asked}`, opened);
    for (const key of recent.keys()) if (recent.size > 8) recent.delete(key);
    return opened;
  };
}
