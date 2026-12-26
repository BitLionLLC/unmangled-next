import type { EdiType } from "../edi/types";
import { type Context, readText } from "../csv/source";
import { chooseEncoding } from "../document";
import { UserError } from "../errors";
import { baseName, formatBytes, plural } from "../format";
import { limits } from "@/config/site";
import type { DocumentFacts, Tool } from "./types";

/** Which tool can take the decoded file further. */
export type Follow = "csv" | "json" | "xml" | `edi${EdiType}`;

export interface FileKind {
  name: string;
  extension: string;
  show: "image" | "pdf" | "text" | "none";
  mime: string;
  /** Can run code when opened. */
  risky?: boolean;
  follow?: Follow;
}

export interface Base64Report {
  facts: DocumentFacts;
  kind: FileKind;
  size: number;
  /** The type written in a data: address, when it says something else. */
  claims: string | null;
  /** Characters that aren't Base64. */
  stray: number;
  strayAt: { line: number; column: number } | null;
  /** The text stops partway through a group, so the end of the file is missing. */
  cutShort: boolean;
  urlSafe: boolean;
}

export interface Base64Options {
  name: string;
  /** Leave out the characters that aren't Base64 and use the rest. */
  skipStray: boolean;
}

export interface Base64Preview {
  before: string;
  blob: Blob | null;
  text: string | null;
  blocked: string | null;
}

interface Base64State {
  blob: Blob;
  head: string;
  before: string;
  kind: FileKind;
  stray: number;
}

const CODES = new Int8Array(128).fill(-1);
[..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].forEach((c, i) => (CODES[c.charCodeAt(0)] = i));
CODES[45] = 62; // - and _ are the URL-safe versions of + and /
CODES[95] = 63;

const kind = (name: string, extension: string, mime: string, show: FileKind["show"] = "none", more: Partial<FileKind> = {}): FileKind => ({ name, extension, mime, show, ...more });
const BINARY = "application/octet-stream";

/** "a PNG image", "an Excel workbook", or just "JSON". */
export const withArticle = (name: string) =>
  /^(JSON|XML|plain text)$/.test(name) ? name : `${/^([aeiou]|Excel|Office|Ogg|EPUB|HEIC|MP|SVG|AVIF|X12)/.test(name) ? "an" : "a"} ${name}`;

/** Recognizes a file by its first bytes, never by what its name or address claims. */
export function detectKind(bytes: Uint8Array, tail: Uint8Array = bytes): FileKind {
  const ascii = (from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));
  const starts = (...signature: number[]) => signature.every((b, i) => bytes[i] === b);
  const four = ascii(0, 4);
  if (ascii(0, 1024).includes("%PDF-")) return kind("PDF", "pdf", "application/pdf", "pdf");
  if (starts(0x89, 0x50, 0x4e, 0x47)) return kind("PNG image", "png", "image/png", "image");
  if (starts(0xff, 0xd8, 0xff)) return kind("JPEG image", "jpg", "image/jpeg", "image");
  if (four === "GIF8") return kind("GIF image", "gif", "image/gif", "image");
  if (four === "RIFF" && ascii(8, 4) === "WEBP") return kind("WebP image", "webp", "image/webp", "image");
  if (four === "RIFF" && ascii(8, 4) === "WAVE") return kind("WAV audio", "wav", "audio/wav");
  if (ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (brand === "avif") return kind("AVIF image", "avif", "image/avif", "image");
    if (/^(heic|heix|mif1)$/.test(brand)) return kind("HEIC photo", "heic", "image/heic");
    return brand === "qt  " ? kind("QuickTime video", "mov", "video/quicktime") : kind("MP4 video or audio", "mp4", "video/mp4");
  }
  if (starts(0x42, 0x4d) && bytes.length > 26 && bytes[6] === 0) return kind("BMP image", "bmp", "image/bmp", "image");
  if (starts(0, 0, 1, 0)) return kind("icon", "ico", "image/x-icon", "image");
  if (four === "II*\0" || four === "MM\0*") return kind("TIFF image", "tif", "image/tiff");
  if (starts(0x50, 0x4b, 3, 4) || starts(0x50, 0x4b, 5, 6)) {
    // The list of names is at the end of a ZIP file, and the first names are at the start.
    const names = new TextDecoder("latin1").decode(bytes) + new TextDecoder("latin1").decode(tail);
    if (names.includes("vbaProject.bin")) return kind("Office file with macros", names.includes("word/") ? "docm" : names.includes("ppt/") ? "pptm" : "xlsm", BINARY, "none", { risky: true });
    if (names.includes("xl/")) return kind("Excel workbook", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    if (names.includes("word/")) return kind("Word document", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    if (names.includes("ppt/")) return kind("PowerPoint file", "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    if (names.includes("application/epub+zip")) return kind("EPUB book", "epub", "application/epub+zip");
    if (names.includes("META-INF/MANIFEST.MF")) return kind("Java program", "jar", BINARY, "none", { risky: true });
    return kind("ZIP archive", "zip", "application/zip");
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return kind("older Office file (Word, Excel, or Outlook)", "doc", BINARY, "none", { risky: true });
  if (starts(0x1f, 0x8b)) return kind("GZIP archive", "gz", "application/gzip");
  if (starts(0x37, 0x7a, 0xbc, 0xaf)) return kind("7-Zip archive", "7z", "application/x-7z-compressed");
  if (ascii(0, 6) === "Rar!\x1a\x07") return kind("RAR archive", "rar", "application/vnd.rar");
  if (starts(0x4d, 0x5a)) return kind("Windows program", "exe", BINARY, "none", { risky: true });
  if (starts(0x7f, 0x45, 0x4c, 0x46)) return kind("Linux program", "bin", BINARY, "none", { risky: true });
  if (starts(0xcf, 0xfa, 0xed, 0xfe) || starts(0xca, 0xfe, 0xba, 0xbe)) return kind("Mac or Java program", "bin", BINARY, "none", { risky: true });
  if (ascii(0, 3) === "ID3" || (starts(0xff) && (bytes[1] & 0xe6) === 0xe2)) return kind("MP3 audio", "mp3", "audio/mpeg");
  if (four === "OggS") return kind("Ogg audio", "ogg", "audio/ogg");
  if (four === "wOFF" || four === "wOF2") return kind("web font", four === "wOFF" ? "woff" : "woff2", "font/woff2");

  const text = decodeText(bytes);
  if (text === null) return kind("file of an unknown type", "bin", BINARY);
  const start = text.trimStart();
  if (/^ISA[^A-Za-z0-9\s]/.test(start)) {
    const type = /[^A-Za-z0-9]ST[^A-Za-z0-9](850|855|856|810|997)[^A-Za-z0-9]/.exec(start)?.[1];
    return kind("X12 EDI file", "edi", "text/plain", "text", type ? { follow: `edi${type}` as Follow } : {});
  }
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(start)) return kind("SVG image", "svg", "image/svg+xml", "text", { risky: true });
  if (/^<(!doctype html|html|head|body|script)/i.test(start)) return kind("web page (HTML)", "html", "text/html", "text", { risky: true });
  if (/^<\?xml|^<[A-Za-z][\w:.-]*[\s>/]/.test(start)) return kind("XML", "xml", "application/xml", "text", { follow: "xml" });
  if (/^[{[]/.test(start)) return kind("JSON", "json", "application/json", "text", { follow: "json" });
  if (start.startsWith("#!")) return kind("script", "txt", "text/plain", "text", { risky: true });
  const lines = start.split(/\r?\n/).slice(0, 6).filter(Boolean);
  if (lines.length > 1 && [",", ";", "\t", "|"].some((d) => lines[0].includes(d) && lines.slice(0, -1).every((l) => l.split(d).length === lines[0].split(d).length)))
    return kind("CSV", "csv", "text/csv", "text", { follow: "csv" });
  return kind("plain text", "txt", "text/plain", "text");
}

function decodeText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  let odd = 0;
  for (const b of bytes) if (b === 0) return null;
    else if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 27) odd++;
  if (odd > bytes.length / 50) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
  } catch {
    const text = new TextDecoder("windows-1252").decode(bytes);
    // Mostly plain letters means text in an older encoding, not a binary file.
    return text.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, "").length > text.length * 0.85 ? text : null;
  }
}

/** Skips what often surrounds Base64: a data: address, quotes, email headers, or BEGIN lines. */
function unwrap(head: string): { from: number; claims: string | null } {
  const lead = /^\s*/.exec(head)![0].length;
  const rest = head.slice(lead);
  const data = /^["'(]*(?:url\(\s*["']?)?data:([^,]{0,500}),/i.exec(rest);
  if (data) {
    if (!/;\s*base64\s*$/i.test(data[1])) throw new UserError("This data: address holds plain text, not Base64, so there is nothing to decode.");
    return { from: lead + data[0].length, claims: data[1].split(";")[0].trim().toLowerCase() || null };
  }
  const begin = /^-----BEGIN [^-]+-----\s*/.exec(rest);
  if (begin) return { from: lead + begin[0].length, claims: null };
  const email = /^(?:[A-Za-z-]+:[^\n]*\n(?:[ \t][^\n]*\n)*)+\r?\n/.exec(rest);
  if (email && /content-transfer-encoding:\s*base64/i.test(email[0])) return { from: lead + email[0].length, claims: null };
  return { from: lead + /^["'`]*/.exec(rest)![0].length, claims: null };
}

export const extensionOf = (name: string) => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1].toLowerCase() ?? "";
/** Keeps a chosen name to something every system can save. */
export const safeName = (name: string) => name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069/\\:*?"<>|]/g, "_").replace(/^\.+/, "").trim().slice(0, 150);

async function decode(blob: Blob, ctx: Context, chosen: Parameters<typeof chooseEncoding>[1]) {
  const { encoding } = await chooseEncoding(blob, chosen, ctx, "Base64 text");
  const parts: Blob[] = [];
  let first: Uint8Array | null = null;
  let last = new Uint8Array(0);
  let from = -1;
  let claims: string | null = null;
  let bits = 0;
  let held = 0;
  let digits = 0;
  let stray = 0;
  let strayAt: { line: number; column: number } | null = null;
  let urlSafe = false;
  let ended = false;
  let padded = false;
  /** Digits since the last padding. */
  let group = 0;
  let line = 1;
  let column = 0;
  let before = "";
  let carry = "";
  for await (const part of readText(blob, encoding, ctx)) {
    let text = carry + part;
    carry = "";
    if (from < 0) {
      before = text.slice(0, 600);
      ({ from, claims } = unwrap(text));
      for (const c of text.slice(0, from)) {
        column++;
        if (c === "\n") [line, column] = [line + 1, 0];
      }
      text = text.slice(from);
    }
    const out = new Uint8Array(Math.ceil((text.length * 3) / 4) + 3);
    let n = 0;
    for (let i = 0; i < text.length; i++) {
      let c = text.charCodeAt(i);
      column++;
      if (c === 10) {
        line++;
        column = 0;
        continue;
      }
      if (c === 13 || c === 32 || c === 9) continue;
      if (c === 45 && text.startsWith("-----END", i)) {
        ended = true;
        break;
      }
      if (c === 37) {
        // %2B, %2F, and %3D, from Base64 that travelled through a web address.
        if (i + 2 >= text.length && !carry) {
          carry = text.slice(i);
          column--;
          break;
        }
        const code = Number.parseInt(text.slice(i + 1, i + 3), 16);
        if ([43, 47, 61, 10, 13].includes(code)) {
          c = code;
          i += 2;
          column += 2;
          if (c === 10 || c === 13) continue;
        }
      }
      if (c === 92 && /[nr/]/.test(text[i + 1] ?? "")) {
        // \n and \/ from Base64 copied out of JSON.
        if (text[i + 1] !== "/") i++;
        column++;
        continue;
      }
      if (c === 61) {
        padded = true;
        continue;
      }
      const value = c < 128 ? CODES[c] : -1;
      if (value < 0) {
        // Whatever closes the quotes or brackets around the text isn't part of it.
        if ((c === 34 || c === 39 || c === 41 || c === 96 || c === 44 || c === 59) && /^["'`),;}\]\s]*$/.test(text.slice(i, i + 50))) continue;
        stray++;
        strayAt ??= { line, column };
        continue;
      }
      if (padded) {
        // Padding in the middle means several encoded pieces were joined. Each starts afresh.
        padded = false;
        bits = held = group = 0;
      }
      group++;
      if (c === 45 || c === 95) urlSafe = true;
      digits++;
      held = (held << 6) | value;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[n++] = (held >> bits) & 0xff;
        held &= (1 << bits) - 1;
      }
    }
    const bytes = out.subarray(0, n);
    if (n) {
      parts.push(new Blob([bytes]));
      first ??= bytes.slice(0, 65_536);
      last = bytes.slice(-65_536);
    }
    if (ended) break;
  }
  return { decoded: new Blob(parts), first: first ?? new Uint8Array(0), last, claims, digits, group, stray, strayAt, urlSafe, before };
}

const sameType = (claim: string, found: FileKind) =>
  claim === found.mime || claim === BINARY || claim === "text/plain" || (claim === "image/jpg" && found.extension === "jpg") || (claim.endsWith("/xml") && found.extension === "xml") || (claim === "application/x-zip-compressed" && found.extension === "zip") || (claim === "image/vnd.microsoft.icon" && found.extension === "ico");

export const base64: Tool<Base64State, Base64Report, Base64Options, Base64Preview> = {
  async analyze(blob, read, ctx) {
    if (blob.size > limits.documentBytes * 2)
      throw new UserError(`This file is ${formatBytes(blob.size)}. This tool holds the result in memory, so it stops at ${formatBytes(limits.documentBytes * 2)}.`);
    const { decoded, first, last, claims, digits, group, stray, strayAt, urlSafe, before } = await decode(blob, ctx, read.encoding);
    if (!decoded.size || stray > digits / 10)
      throw new UserError("This doesn't look like Base64. Base64 is one long run of letters, digits, + and /, often ending in =.");
    const found = detectKind(first, last);
    const head = found.show === "text" ? (decodeText(first) ?? "") : "";
    return {
      state: { blob: decoded, head, before, kind: found, stray },
      report: {
        facts: { bytes: blob.size, about: "Base64 text" },
        kind: found,
        size: decoded.size,
        claims: claims && !sameType(claims, found) ? claims : null,
        stray,
        strayAt,
        cutShort: group % 4 === 1,
        urlSafe,
      },
    };
  },

  preview({ blob, head, before, kind, stray }, options) {
    return {
      before,
      blob: kind.show === "image" || kind.show === "pdf" ? new Blob([blob], { type: kind.mime }) : null,
      text: kind.show === "text" ? head.slice(0, 3000) : null,
      blocked: stray && !options.skipStray ? "Some characters can't be Base64. Copy the text again, or choose above to leave them out." : null,
    };
  },

  async run(_blob, { blob, kind, stray }, { options, fileName }) {
    if (stray && !options.skipStray) throw new UserError("Decide what to do with the characters that aren't Base64 first.");
    return {
      files: [{ name: safeName(options.name) || `${baseName(fileName)}.${kind.extension}`, blob: new Blob([blob], { type: kind.mime }), rows: null }],
      summary: {
        read: 0, changed: 0, removed: 0, skipped: 0, written: 0,
        counts: [["Bytes written", blob.size], ["Characters left out", stray]],
        notes: [
          `The content is ${withArticle(kind.name)}, going by its first bytes.`,
          ...(stray ? [`${plural(stray, "character")} that can't be part of Base64 ${stray === 1 ? "was" : "were"} left out, as you chose.`] : ["Every character was decoded. Only spaces, line breaks, and wrapping were skipped."]),
        ],
      },
    };
  },
};
