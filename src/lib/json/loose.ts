import type { Context } from "../csv/source";
import { pauser } from "../document";
import { UserError } from "../errors";

/** A number whose exact digits a JavaScript number can't hold, such as a 20-digit ID. */
export class LongNumber {
  constructor(readonly raw: string) {}
}
/** Keys and values side by side, so that order, repeated keys, and names like "__proto__" are all safe. */
export class JsonObject {
  keys: string[] = [];
  values: JsonValue[] = [];
}
export type JsonValue = null | boolean | number | string | LongNumber | JsonObject | JsonValue[];

export type Problem =
  | "comment" | "trailingComma" | "extraComma" | "missingComma" | "quotes" | "unquotedKey" | "unquotedText" | "innerQuote"
  | "lineBreak" | "escape" | "python" | "notANumber" | "leadingZero" | "numberStyle" | "unclosedText" | "missingColon"
  | "missingValue" | "wrongBracket" | "extraBracket" | "endsEarly" | "wrapper" | "lines" | "space";

export interface Edit {
  start: number;
  end: number;
  text: string;
  /** Used instead of `text` when the visitor picks the other way to fix this. */
  other?: string;
  problem: Problem;
}

export interface LooseResult {
  /** In file order, never overlapping. */
  edits: Edit[];
  values: JsonValue[];
  repeatedKeys: number;
  /** Position of the first thing that can't be repaired with any confidence. */
  stuck: number | null;
}

interface Frame {
  object: JsonObject | null;
  array: JsonValue[] | null;
  key: string;
  seen: Set<string> | null;
  state: "key" | "colon" | "value" | "after";
  /** Where the last comma is, until something follows it. */
  comma: number;
  /** Where the last value or key ended. */
  end: number;
}

const isSpace = (c: number) => c === 32 || c === 10 || c === 13 || c === 9;
const PAIRS: Record<string, string> = { '"': '"', "'": "'", "`": "`", "“": "”", "”": "”", "„": "“", "‘": "’", "’": "’", "«": "»" };
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=[\s,}\]:/#;)]|$)/y;
const KEY_NEXT = /\s*(?:["'“‘`}\]#]|[\p{L}\p{N}_$.-]+\s*:|\/[/*]|$)/uy;
const VALUE_NEXT = /\s*(?:["'“‘`[{\]}#\d.+-]|true\b|false\b|null\b|True\b|False\b|None\b|NaN\b|undefined\b|\/[/*]|$)/y;
const NEXT_LINE = /\s*(?:"[^"\n]*"\s*:|[}\]])/y;
const KEY_CONTINUES = /[^\n":]*"\s*:/y;
const CALL = /(?:new\s+)?[A-Za-z_$][\w$]*\(\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|-?\d+(?:\.\d+)?)?\s*\)/y;
const PREFIX = /\s*(?:```\w*\s*|(?:(?:export\s+default|(?:var|let|const)\s+[\w$]+\s*=|module\.exports\s*=|[A-Za-z_$][\w$.]*\s*[=(])\s*))(?=[{[])/y;
const SUFFIX = /[\s;)]*(?:```)?\s*$/y;
const WINDOWS_PATH = /"[A-Za-z]:\\(?!\\)/y;
const LAST_ENTRY = /(?:\s|;|\/\/[^\n\r]*|#[^\n\r]*|\/\*[\s\S]*?(?:\*\/|$))*(?:[}\]]|$)/y;
const WORDS: Record<string, [text: string, value: JsonValue, problem: Problem]> = {
  True: ["true", true, "python"], TRUE: ["true", true, "python"], False: ["false", false, "python"], FALSE: ["false", false, "python"],
  None: ["null", null, "python"], NULL: ["null", null, "python"], Null: ["null", null, "python"], nil: ["null", null, "python"],
  undefined: ["null", null, "notANumber"], NaN: ["null", null, "notANumber"], Infinity: ["null", null, "notANumber"],
  "-Infinity": ["null", null, "notANumber"], "+Infinity": ["null", null, "notANumber"], nan: ["null", null, "notANumber"],
};

const test = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

export function toNumber(raw: string): number | LongNumber {
  const value = Number(raw);
  return String(value) === raw ? value : new LongNumber(raw);
}

/**
 * Reads JSON and near-JSON in one pass. Valid JSON gives no edits. Anything else gives the
 * smallest changes that make it valid, so the rest of the file stays exactly as it was.
 */
export async function readLoose(text: string, ctx: Context): Promise<LooseResult> {
  const pause = pauser(ctx);
  const edits: Edit[] = [];
  const values: JsonValue[] = [];
  const ends: { start: number; end: number; comma: number }[] = [];
  const names = new Map<string, string>();
  const stack: Frame[] = [];
  let repeatedKeys = 0;
  let stuck: number | null = null;
  let i = 0;
  let steps = 0;

  const edit = (problem: Problem, start: number, end: number, replacement: string, other?: string) => {
    edits.push({ start, end, text: replacement, problem, ...(other !== undefined && { other }) });
  };

  const skipSpace = () => {
    for (;;) {
      const c = text.charCodeAt(i);
      if (isSpace(c)) i++;
      else if (c === 0xa0 || c === 0xfeff || (c >= 0x2000 && c <= 0x200d) || c === 0x2028 || c === 0x2029 || c === 0x3000) {
        edit("space", i, i + 1, " ");
        i++;
      } else if ((c === 47 && (text.charCodeAt(i + 1) === 47 || text.charCodeAt(i + 1) === 42)) || c === 35) {
        const block = text.charCodeAt(i + 1) === 42 && c === 47;
        let end: number;
        if (block) {
          const close = text.indexOf("*/", i + 2);
          end = close < 0 ? text.length : close + 2;
        } else {
          end = i;
          while (end < text.length && text.charCodeAt(end) !== 10 && text.charCodeAt(end) !== 13) end++;
        }
        let start = i;
        while (start > 0 && (text.charCodeAt(start - 1) === 32 || text.charCodeAt(start - 1) === 9)) start--;
        edit("comment", start, end, "");
        i = end;
      } else return;
    }
  };

  /** Whether the quote at `at` ends the text, or is a quotation mark someone forgot to escape. */
  const closes = (at: number, frame: Frame | undefined, isKey: boolean) => {
    let n = at + 1;
    let newLine = false;
    while (isSpace(text.charCodeAt(n))) if (text.charCodeAt(n++) === 10) newLine = true;
    if (n >= text.length || newLine) return true;
    const c = text[n];
    if (isKey) return c === ":" || c === "=" || !test(KEY_CONTINUES, text, at + 1);
    if (c === "}" || c === "]" || c === ":" || c === "#" || c === ";" || c === ")") return true;
    if (c === "/") return text[n + 1] === "/" || text[n + 1] === "*";
    if (c === ",") return test(frame?.object ? KEY_NEXT : VALUE_NEXT, text, n + 1) !== null;
    if (c === '"') return n > at + 1 || !/^[\s,}\]]?$/.test(text[n + 1] ?? "");
    return !frame && (c === "{" || c === "[");
  };

  /** Reads text in any kind of quotes, leaving `i` after it. */
  const readString = (frame: Frame | undefined, isKey: boolean): string => {
    const start = i;
    const open = text[i];
    if (open !== '"') {
      const close = PAIRS[open];
      let value = "";
      let j = i + 1;
      for (; ; j++) {
        if (j >= text.length) {
          edit("unclosedText", start, j, JSON.stringify(value));
          i = j;
          return value;
        }
        const c = text[j];
        if (c === "\\") {
          const next = text[++j] ?? "";
          if (next === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(j + 1, j + 5))) {
            value += String.fromCharCode(Number.parseInt(text.slice(j + 1, j + 5), 16));
            j += 4;
          } else if (next === "x" && /^[0-9a-fA-F]{2}$/.test(text.slice(j + 1, j + 3))) {
            value += String.fromCharCode(Number.parseInt(text.slice(j + 1, j + 3), 16));
            j += 2;
          } else if (next === "\n") continue;
          else value += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" } as Record<string, string>)[next] ?? (/["'`\\/]/.test(next) ? next : `\\${next}`);
        } else if ((c === close || (close === "”" && c === '"')) && (closes(j, frame, isKey) || close === "`")) {
          break;
        } else value += c;
      }
      i = j + 1;
      edit("quotes", start, i, JSON.stringify(value));
      return value;
    }

    let j = i + 1;
    let escaped = false;
    const before = edits.length;
    // In "C:\Users\new", the \n was never meant as a line break. Once one backslash is
    // plainly wrong, every single backslash in that path gets doubled.
    const path = test(WINDOWS_PATH, text, i) !== null;
    let doubling = false;
    const plausible: number[] = [];
    for (; ; j++) {
      const c = text.charCodeAt(j);
      if (c === 34) {
        if (closes(j, frame, isKey)) break;
        edit("innerQuote", j, j + 1, '\\"');
      } else if (c === 92) {
        escaped = true;
        const next = text[j + 1];
        const letter = next !== undefined && "bfnrtu".includes(next);
        if (doubling && letter) edit("escape", j, j + 1, "\\\\");
        else if (next === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(j + 2, j + 6))) {
          if (path) plausible.push(j);
          j += 5;
        } else if (next !== undefined && '"\\/bfnrt'.includes(next)) {
          if (path && letter) plausible.push(j);
          j++;
        }
        else if (next === "'") {
          edit("escape", j, j + 2, "'");
          j++;
        } else {
          if (path && !doubling) {
            doubling = true;
            for (const at of plausible) edit("escape", at, at + 1, "\\\\");
          }
          edit("escape", j, j + 1, "\\\\");
        }
      } else if (c < 32) {
        if (c === 10 || c === 13) {
          // A closing quote that was left out: the next line starts a new entry.
          if (test(NEXT_LINE, text, j)) {
            let end = j;
            while (isSpace(text.charCodeAt(end - 1)) || text.charCodeAt(end - 1) === 44) end--;
            edit("unclosedText", end, end, '"');
            i = end;
            return fixed(start + 1, end, before);
          }
        }
        edit("lineBreak", j, j + 1, ({ 10: "\\n", 13: "\\r", 9: "\\t", 8: "\\b", 12: "\\f" } as Record<number, string>)[c] ?? `\\u${c.toString(16).padStart(4, "0")}`);
      } else if (j >= text.length) {
        edit("unclosedText", j, j, '"');
        i = j;
        return fixed(start + 1, j, before);
      }
    }
    i = j + 1;
    if (edits.length > before) return fixed(start + 1, j, before);
    const raw = text.slice(start + 1, j);
    return escaped ? (JSON.parse(`"${raw}"`) as string) : raw;
  };

  /** The value of a text after the edits made inside it. */
  const fixed = (start: number, end: number, from: number) => {
    let out = "";
    let at = start;
    for (const e of edits.slice(from).sort((a, b) => a.start - b.start)) {
      if (e.start >= end) break;
      out += text.slice(at, e.start) + e.text;
      at = e.end;
    }
    try {
      return JSON.parse(`"${out}${text.slice(at, end)}"`) as string;
    } catch {
      return "";
    }
  };

  /** Reads a number or word, repairing it if needed. */
  const readWord = (atRoot: boolean): JsonValue | undefined => {
    const start = i;
    const number = test(NUMBER, text, i);
    if (number) {
      i += number[0].length;
      return toNumber(number[0]);
    }
    const word = /[^\s,{}[\]:"]*/y;
    const token = test(word, text, i)![0];
    if (token === "true" || token === "false" || token === "null") {
      i += token.length;
      return token === "null" ? null : token === "true";
    }
    if (Object.hasOwn(WORDS, token)) {
      const [replacement, value, problem] = WORDS[token];
      i += token.length;
      edit(problem, start, i, replacement, problem === "notANumber" ? JSON.stringify(token) : undefined);
      return value;
    }
    const call = test(CALL, text, i);
    if (call) {
      i += call[0].length;
      const inner = call[1] ?? "null";
      const clean = inner.startsWith("'") ? JSON.stringify(inner.slice(1, -1).replaceAll("\\'", "'")) : inner;
      edit("wrapper", start, i, clean);
      return null;
    }
    if (/^[uUbBrR]$/.test(token.slice(0, 1)) && (text[i + 1] === "'" || text[i + 1] === '"')) {
      edit("python", i, i + 1, "");
      i++;
      return readString(stack.at(-1), false);
    }
    if (/^[+-]?0\d+(\.\d+)?$/.test(token)) {
      i += token.length;
      const sign = token[0] === "-" ? "-" : "";
      edit("leadingZero", start, i, JSON.stringify(token), sign + token.replace(/^[+-]/, "").replace(/^0+(?=\d)/, ""));
      return token;
    }
    if (/^[+-]?(?!0\d)(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(token) || /^0[xX][0-9a-fA-F]+$/.test(token)) {
      i += token.length;
      const clean = /^0x/i.test(token) ? BigInt(token).toString() : token.replace(/^\+/, "").replace(/^(-?)\./, "$10.").replace(/\.(?=$|[eE])/, "");
      edit("numberStyle", start, i, clean);
      return toNumber(clean);
    }
    if (atRoot) return undefined;
    // Words without quotes, up to the end of the entry.
    let end = i;
    while (end < text.length && !",{}[]\n\r\"".includes(text[end])) end++;
    while (end > i && isSpace(text.charCodeAt(end - 1))) end--;
    if (end === i) return undefined;
    i = end;
    const value = text.slice(start, end);
    edit("unquotedText", start, end, JSON.stringify(value));
    return value;
  };

  const add = (value: JsonValue, start: number) => {
    const frame = stack.at(-1);
    if (!frame) {
      values.push(value);
      ends.push({ start, end: i, comma: -1 });
      return;
    }
    if (frame.array) frame.array.push(value);
    else {
      frame.object!.keys.push(frame.key);
      frame.object!.values.push(value);
      if (frame.seen ? frame.seen.has(frame.key) : frame.object!.keys.indexOf(frame.key) < frame.object!.keys.length - 1) repeatedKeys++;
      // Looking through a list is quicker for small objects; big ones get an index.
      if (frame.seen) frame.seen.add(frame.key);
      else if (frame.object!.keys.length > 16) frame.seen = new Set(frame.object!.keys);
    }
    frame.state = "after";
    frame.comma = -1;
    frame.end = i;
  };

  const roots: number[] = [];
  const open = (isObject: boolean) => {
    if (!stack.length) roots.push(i);
    stack.push({ object: isObject ? new JsonObject() : null, array: isObject ? null : [], key: "", seen: null, state: isObject ? "key" : "value", comma: -1, end: i + 1 });
    i++;
  };

  /** Ends the innermost object or list. `at` is where anything missing goes. */
  const close = (at: number) => {
    const frame = stack.at(-1)!;
    if (frame.comma >= 0) edit("trailingComma", frame.comma, frame.comma + 1, "");
    else if (frame.state === "colon") {
      edit("missingValue", at, at, ": null");
      add(null, at);
    } else if (frame.object && frame.state === "value") {
      edit("missingValue", at, at, " null");
      add(null, at);
    }
    stack.pop();
    const value = frame.object ?? frame.array!;
    add(value, stack.length ? at : roots.at(-1)!);
  };

  const prefix = test(PREFIX, text, 0);
  if (prefix?.[0].trim()) {
    edit("wrapper", 0, prefix[0].length, "");
    i = prefix[0].length;
  }

  while (stuck === null) {
    if ((++steps & 0xfff) === 0) {
      ctx.progress(i, text.length);
      await pause();
    }
    skipSpace();
    const frame = stack.at(-1);
    const c = text[i];

    if (c === undefined) {
      if (!frame) break;
      const count = stack.length;
      for (let n = 0; n < count; n++) {
        const closer = stack.at(-1)!.object ? "}" : "]";
        close(i);
        edit("endsEarly", i, i, closer);
      }
      break;
    }

    if (!frame) {
      if (values.length) {
        const suffix = test(SUFFIX, text, i);
        if (suffix && suffix[0]) {
          edit("wrapper", i, text.length, "");
          break;
        }
        if (c === ",") {
          const last = ends.at(-1)!;
          if (last.comma < 0) last.comma = i;
          else edit("extraComma", i, i + 1, "");
          i++;
          continue;
        }
        if (c === "}" || c === "]") {
          edit("extraBracket", i, i + 1, "");
          i++;
          continue;
        }
      }
      if (c === "{" || c === "[") open(c === "{");
      else {
        const start = i;
        if (c === '"' || c === "'") add(readString(undefined, false), start);
        else {
          const value = readWord(true);
          if (value !== undefined) add(value, start);
          else if (values.length) stuck = i;
          else
            throw new UserError(
              c === "<"
                ? "This is HTML or XML, not JSON. If it came from an API, the server may have sent an error page instead of data."
                : "This doesn't look like JSON. JSON usually starts with { or [.",
            );
        }
      }
      continue;
    }

    if (c === "}" || c === "]") {
      const matches = c === "}" ? frame.object : frame.array;
      if (matches) {
        const at = frame.end;
        i++;
        close(at);
      } else if (stack.some((f) => (c === "}" ? f.object : f.array))) {
        const at = frame.end;
        close(at);
        edit("wrongBracket", at, at, frame.object ? "}" : "]");
      } else {
        edit("wrongBracket", i, i + 1, frame.object ? "}" : "]");
        const at = frame.end;
        i++;
        close(at);
      }
      continue;
    }

    if (frame.state === "after") {
      if (c === ",") {
        frame.comma = i++;
        frame.state = frame.object ? "key" : "value";
        continue;
      }
      if (c === ";") {
        const last = test(LAST_ENTRY, text, i + 1) !== null;
        edit("extraComma", i, i + 1, last ? "" : ",");
        i++;
        if (last) continue;
        frame.state = frame.object ? "key" : "value";
        continue;
      }
      if (c === ":" || c === "=" || c === ")") {
        stuck = i;
        continue;
      }
      edit("missingComma", frame.end, frame.end, ",");
      frame.state = frame.object ? "key" : "value";
      continue;
    }

    if (frame.state === "key") {
      if (c === ",") {
        edit("extraComma", i, i + 1, "");
        i++;
        continue;
      }
      let key: string;
      if (Object.hasOwn(PAIRS, c)) key = readString(frame, true);
      else {
        const start = i;
        const word = test(/[^\s,{}[\]:="'][^,{}[\]:="'\n]*/y, text, i);
        if (!word) {
          stuck = i;
          continue;
        }
        key = word[0].trimEnd();
        i += key.length;
        edit("unquotedKey", start, i, JSON.stringify(key));
      }
      const same = names.get(key);
      if (same === undefined && names.size < 100_000) names.set(key, key);
      frame.key = same ?? key;
      frame.comma = -1;
      frame.end = i;
      frame.state = "colon";
      continue;
    }

    if (frame.state === "colon") {
      if (c === ":") i++;
      else if (c === "=") {
        const length = text[i + 1] === ">" ? 2 : 1;
        edit("missingColon", i, i + length, ":");
        i += length;
      } else if (c === ",") {
        edit("missingValue", frame.end, frame.end, ": null");
        add(null, i);
        continue;
      } else edit("missingColon", frame.end, frame.end, ":");
      frame.end = i;
      frame.state = "value";
      continue;
    }

    // A value is due.
    if (c === ",") {
      if (frame.object) {
        edit("missingValue", frame.end, frame.end, " null");
        const at = i;
        i = frame.end;
        add(null, at);
        i = at;
      } else {
        edit("extraComma", i, i + 1, "");
        i++;
      }
      continue;
    }
    if (c === "{" || c === "[") {
      open(c === "{");
      continue;
    }
    const start = i;
    if (Object.hasOwn(PAIRS, c)) {
      add(readString(frame, false), start);
      continue;
    }
    const value = readWord(false);
    if (value === undefined) stuck = i;
    else add(value, start);
  }

  const lastComma = ends.at(-1)?.comma ?? -1;
  if (lastComma >= 0) edit("trailingComma", lastComma, lastComma + 1, "");
  // Several values in one file, usually one on each line. A list holds them all.
  if (values.length > 1 && stuck === null) {
    edit("lines", ends[0].start, ends[0].start, "[");
    ends.forEach(({ end, comma }, n) => {
      const last = n === ends.length - 1;
      if (!last && comma < 0) edit("lines", end, end, ",");
      if (last) edit("lines", end, end, "]");
    });
  }

  edits.sort((a, b) => a.start - b.start || Number(a.end > a.start) - Number(b.end > b.start));
  return { edits, values, repeatedKeys, stuck };
}

/** Writes valid JSON again with other spacing. Numbers and text stay exactly as written. */
export async function relayout(text: string, pretty: boolean, write: (part: string) => void, ctx: Context) {
  const pause = pauser(ctx);
  const line = (depth: number) => (pretty ? `\n${"  ".repeat(depth)}` : "");
  let depth = 0;
  let out = "";
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text.charCodeAt(j) !== 34) j += text.charCodeAt(j) === 92 ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "{" || c === "[") {
      let j = i + 1;
      while (isSpace(text.charCodeAt(j))) j++;
      if (text[j] === "}" || text[j] === "]") {
        out += c + text[j];
        i = j + 1;
      } else {
        out += c + line(++depth);
        i++;
      }
    } else if (c === "}" || c === "]") {
      out += line(--depth) + c;
      i++;
    } else if (c === ",") {
      out += c + line(depth);
      i++;
    } else if (c === ":") {
      out += pretty ? ": " : ":";
      i++;
    } else if (isSpace(text.charCodeAt(i))) i++;
    else {
      const start = i;
      while (i < text.length && !/[\s,}\]]/.test(text[i])) i++;
      out += text.slice(start, i);
    }
    if (out.length > 200_000) {
      write(out);
      out = "";
      ctx.progress(i, text.length);
      await pause();
    }
  }
  write(pretty ? `${out}\n` : out);
}

