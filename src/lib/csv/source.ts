import { CancelledError, UserError } from "../errors";
import type { ReadPlan } from "./read";
import type { CsvRecord } from "./reader";
import { accentedLines, guessLegacy } from "./legacy";

export type Encoding =
  | "utf-8" | "utf-16le" | "utf-16be" | "windows-1252" | "windows-1250" | "windows-1251" | "windows-1253"
  | "windows-1254" | "macintosh" | "shift_jis" | "gb18030" | "big5" | "euc-kr";

export interface Context {
  isCancelled(): boolean;
  progress(done: number, total: number): void;
  /** Set while several tools check the same file at once, so it's read only once. */
  shared?: SharedRead;
}

export interface SharedRead {
  plan: ReadPlan;
  /** Taken by the tool's first pass over the file. Any later pass reads the file itself. */
  records?: AsyncGenerator<CsvRecord[]>;
}

export const quietContext: Context = { isCancelled: () => false, progress: () => {} };

const CHUNK = 1 << 20;

/** Reads a file one megabyte at a time. Each read is a pause where a cancel can land. */
export async function* readBytes(blob: Blob, ctx: Context): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < blob.size; at += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
    if (ctx.isCancelled()) throw new CancelledError();
    yield bytes;
    ctx.progress(Math.min(at + CHUNK, blob.size), blob.size);
  }
}

export async function* readText(blob: Blob, encoding: Encoding, ctx: Context): AsyncGenerator<string> {
  const decoder = new TextDecoder(encoding);
  for await (const bytes of readBytes(blob, ctx)) yield decoder.decode(bytes, { stream: true });
  const rest = decoder.decode();
  if (rest) yield rest;
}

const startsWith = (bytes: Uint8Array, ...signature: number[]) => signature.every((b, i) => bytes[i] === b);

export interface DetectedEncoding {
  encoding: Encoding;
  hasBom: boolean;
  /** True when nothing in the file proves the encoding and the visitor should check it. */
  guessed: boolean;
}

/** `wanted` names what the tool reads, for messages about files that are something else. */
export async function detectEncoding(blob: Blob, ctx: Context = quietContext, wanted = "a CSV"): Promise<DetectedEncoding> {
  const csv = wanted === "a CSV";
  const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
  if (startsWith(head, 0x50, 0x4b, 0x03, 0x04))
    throw new UserError(
      csv ? "This is a ZIP file or a damaged Excel workbook, not a CSV. Unpack a ZIP first. Open a workbook in Excel and save a new copy." : `This is an Excel workbook or ZIP file, not ${wanted}.`,
    );
  if (startsWith(head, 0xd0, 0xcf, 0x11, 0xe0))
    throw new UserError(`This is an older Office file (.xls or .doc), or a workbook with a password, not ${wanted}.${csv ? " Open it in Excel and save a copy as .xlsx without a password first." : ""}`);
  if (startsWith(head, 0x25, 0x50, 0x44, 0x46))
    throw new UserError(`This is a PDF, not ${wanted}.${csv ? " Export the data as CSV from the program that made it." : ""}`);

  if (startsWith(head, 0xef, 0xbb, 0xbf)) return { encoding: "utf-8", hasBom: true, guessed: false };
  if (startsWith(head, 0xff, 0xfe)) return { encoding: "utf-16le", hasBom: true, guessed: false };
  if (startsWith(head, 0xfe, 0xff)) return { encoding: "utf-16be", hasBom: true, guessed: false };

  let zerosEven = 0;
  let zerosOdd = 0;
  head.forEach((b, i) => {
    if (b !== 0) return;
    if (i % 2) zerosOdd++;
    else zerosEven++;
  });
  if (zerosOdd + zerosEven > 0) {
    if (zerosOdd > head.length / 8 && zerosEven === 0) return { encoding: "utf-16le", hasBom: false, guessed: true };
    if (zerosEven > head.length / 8 && zerosOdd === 0) return { encoding: "utf-16be", hasBom: false, guessed: true };
    throw new UserError(`This file doesn't look like text, so it can't be read as ${wanted}.`);
  }

  const strict = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const bytes of readBytes(blob, ctx)) strict.decode(bytes, { stream: true });
    strict.decode();
    return { encoding: "utf-8", hasBom: false, guessed: false };
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    return { encoding: guessLegacy(await accentedLines(blob, ctx)), hasBom: false, guessed: true };
  }
}
