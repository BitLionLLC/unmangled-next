import { UserError } from "../errors";

/**
 * A streaming CSV reader that keeps going when the file is broken.
 *
 * General-purpose parsers stop at, or quietly swallow, everything after a missing quote.
 * This one notices, recovers at the end of that line, and reports the exact line number.
 * On valid files it must agree with PapaParse; tests/unit/reader.test.ts checks that.
 */

export const STRAY_QUOTE = 1;
export const UNCLOSED_QUOTE = 2;

export type LineEnd = "\n" | "\r\n" | "\r" | "";

export interface CsvRecord {
  cells: string[];
  /** The record exactly as written, without its line ending. */
  raw: string;
  eol: LineEnd;
  /** Line in the original file where this record starts, counting from 1. */
  line: number;
  lineCount: number;
  flags: number;
  blank: boolean;
}

/** An open quote that runs this far without closing is treated as a mistake. */
const MAX_QUOTED = 1_000_000;
const MAX_RECORD = 32_000_000;

interface Parsed {
  cells: string[];
  end: number;
  flags: number;
  unclosed: boolean;
}

/** Parses one physical line. An opening quote with no partner is dropped and flagged. */
export function parseLine(text: string, delimiter: string): { cells: string[]; flags: number } {
  const parsed = parseFields(text, 0, delimiter, true, () => text.length, true) as Parsed;
  return { cells: parsed.cells, flags: parsed.flags };
}

/** Returns null when more text is needed to be sure. */
function parseFields(
  buf: string,
  start: number,
  delimiter: string,
  final: boolean,
  findEol: (from: number) => number,
  dropUnclosed: boolean,
): Parsed | null {
  const cells: string[] = [];
  let flags = 0;
  let i = start;

  for (;;) {
    if (i >= buf.length && !final) return null;
    let f = i;
    while (buf[f] === " ") f++;
    let unquotedFrom = i;
    let quotedDone = false;

    if (buf[f] === '"') {
      const quoted = readQuoted(buf, f + 1, delimiter, final);
      if (quoted === "more") return null;
      if (quoted === "unclosed") {
        if (!dropUnclosed) return { cells, end: buf.length, flags: flags | UNCLOSED_QUOTE, unclosed: true };
        flags |= UNCLOSED_QUOTE;
        unquotedFrom = f + 1;
      } else {
        if (f > i || quoted.stray) flags |= STRAY_QUOTE;
        cells.push(quoted.value);
        i = quoted.end;
        quotedDone = true;
      }
    }

    if (!quotedDone) {
      const eol = findEol(unquotedFrom);
      const comma = buf.indexOf(delimiter, unquotedFrom);
      const end = comma >= 0 && (eol < 0 || comma < eol) ? comma : eol >= 0 ? eol : buf.length;
      if (end === buf.length && !final) return null;
      const value = buf.slice(unquotedFrom, end);
      if (value.includes('"')) flags |= STRAY_QUOTE;
      cells.push(value);
      i = end;
    }

    if (i < buf.length && buf.startsWith(delimiter, i)) i += delimiter.length;
    else return { cells, end: i, flags, unclosed: false };
  }
}

function readQuoted(
  buf: string,
  from: number,
  delimiter: string,
  final: boolean,
): "more" | "unclosed" | { value: string; end: number; stray: boolean } {
  const endsField = (at: number) =>
    at >= buf.length || buf[at] === "\n" || buf[at] === "\r" || buf.startsWith(delimiter, at);
  let value = "";
  let stray = false;
  let at = from;

  for (;;) {
    const quote = buf.indexOf('"', at);
    if (quote < 0) return final || buf.length - from > MAX_QUOTED ? "unclosed" : "more";
    if (quote - from > MAX_QUOTED) return "unclosed";
    if (quote + 2 >= buf.length && !final) return "more";

    if (buf[quote + 1] === '"') {
      // `"He said "hi""`: after a stray quote, a doubled quote at the end of a field is
      // one literal quote and the closing quote, not an escape.
      if (stray && endsField(quote + 2)) return { value: value + buf.slice(at, quote + 1), end: quote + 2, stray };
      value += buf.slice(at, quote + 1);
      at = quote + 2;
      continue;
    }
    if (endsField(quote + 1)) return { value: value + buf.slice(at, quote), end: quote + 1, stray };

    let after = quote + 1;
    while (buf[after] === " ") after++;
    if (after >= buf.length && !final) return "more";
    if (after > quote + 1 && endsField(after)) return { value: value + buf.slice(at, quote), end: after, stray: true };

    stray = true;
    value += buf.slice(at, quote + 1);
    at = quote + 1;
  }
}

export class CsvReader {
  /** Usual column count. Lets the reader tell a long note from a missing quote. */
  expected = 0;
  private buf = "";
  private pos = 0;
  private line = 1;
  private final = false;
  private nextLf = -1;
  private nextCr = -1;

  constructor(readonly delimiter: string) {}

  push(text: string) {
    this.buf = this.buf.slice(this.pos) + text;
    this.pos = 0;
    this.nextLf = this.nextCr = -1;
  }

  end() {
    this.final = true;
    this.nextLf = this.nextCr = -1;
  }

  /** The next complete record, or null when more text is needed (or the file is finished). */
  next(): CsvRecord | null {
    const { buf, pos } = this;
    if (pos >= buf.length) return null;
    const lineEnd = this.findEol(pos);
    if (lineEnd < 0 && !this.final) {
      if (buf.length - pos > MAX_RECORD)
        throw new UserError("One line in this file is over 32 million characters long, so it can't be read as a CSV.");
      return null;
    }
    const stop = lineEnd < 0 ? buf.length : lineEnd;
    if (stop === buf.length - 1 && buf[stop] === "\r" && !this.final) return null;

    const text = buf.slice(pos, stop);
    if (!text.includes('"')) return this.emit(text.split(this.delimiter), stop, 0, 1);

    let parsed = parseFields(buf, pos, this.delimiter, this.final, (from) => this.scanEol(from), false);
    if (!parsed) {
      if (buf.length - pos > MAX_RECORD) throw new UserError("One row in this file is too long to read.");
      return null;
    }
    if (parsed.end === buf.length - 1 && buf[parsed.end] === "\r" && !this.final) return null;

    const swallowed =
      parsed.end > stop && parsed.flags & STRAY_QUOTE && this.swallowedRows(text, stop, parsed);
    if (parsed.unclosed || swallowed) {
      const line = parseLine(text, this.delimiter);
      parsed = { cells: line.cells, flags: line.flags | UNCLOSED_QUOTE, end: stop, unclosed: true };
    }
    const lines = parsed.end > stop ? countLines(buf.slice(pos, parsed.end)) : 1;
    return this.emit(parsed.cells, parsed.end, parsed.flags, lines);
  }

  /**
   * True when a multi-line quoted cell is really several rows eaten by a missing quote.
   * The giveaway is a later quote that opens a field: one right after a separator or at
   * the start of a line. Quotes inside a real note come after spaces or words.
   */
  private swallowedRows(firstLine: string, stop: number, parsed: Parsed): boolean {
    if (this.expected < 2) return false;
    const { buf, delimiter } = this;
    let opensField = false;
    for (let q = buf.indexOf('"', stop); q >= 0 && q < parsed.end - 1 && !opensField; q = buf.indexOf('"', q + 1)) {
      const after = buf[q + 1];
      opensField =
        (buf.startsWith(delimiter, q - delimiter.length) || buf[q - 1] === "\n" || buf[q - 1] === "\r") &&
        after !== delimiter && after !== "\n" && after !== "\r";
    }
    if (!opensField) return false;
    if (parseLine(firstLine, delimiter).cells.length === this.expected) return true;
    if (parsed.cells.length === this.expected) return false;
    const from = stop + (buf.startsWith("\r\n", stop) ? 2 : 1);
    const nextEnd = this.scanEol(from);
    const second = buf.slice(from, nextEnd < 0 ? undefined : nextEnd);
    return parseLine(second, delimiter).cells.length === this.expected;
  }

  private emit(cells: string[], end: number, flags: number, lineCount: number): CsvRecord {
    const { buf } = this;
    const eol: LineEnd =
      buf[end] === "\n" ? "\n" : buf[end] === "\r" ? (buf[end + 1] === "\n" ? "\r\n" : "\r") : "";
    const raw = buf.slice(this.pos, end);
    const blank = cells.length === 1 && raw.trim() === "";
    const record: CsvRecord = { cells, raw, eol, line: this.line, lineCount, flags, blank };
    this.pos = end + eol.length;
    this.line += lineCount;
    return record;
  }

  /** Cached, so a file with no carriage returns isn't searched to the end on every row. */
  private findEol(from: number): number {
    if (this.nextLf < from) this.nextLf = orInfinity(this.buf.indexOf("\n", from));
    if (this.nextCr < from) this.nextCr = orInfinity(this.buf.indexOf("\r", from));
    const nearest = Math.min(this.nextLf, this.nextCr);
    return nearest === Infinity ? -1 : nearest;
  }

  /** Like findEol, but may look ahead of the current row without disturbing the cache. */
  private scanEol(from: number): number {
    if (from <= this.nextLf && from <= this.nextCr) return this.findEol(from);
    const lf = orInfinity(this.buf.indexOf("\n", from));
    const cr = this.nextCr === Infinity ? Infinity : orInfinity(this.buf.indexOf("\r", from));
    const nearest = Math.min(lf, cr);
    return nearest === Infinity ? -1 : nearest;
  }
}

const orInfinity = (index: number) => (index < 0 ? Infinity : index);
const countLines = (text: string) => (text.match(/\r\n|\n|\r/g)?.length ?? 0) + 1;
