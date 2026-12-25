/**
 * Repairs text that was saved as UTF-8 but read as Windows-1252, which turns "é" into
 * "Ã©". Only sequences that are valid UTF-8 underneath are changed.
 */
const byteOf = new Map<string, number>();
new TextDecoder("windows-1252")
  .decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128))
  .split("")
  .forEach((char, i) => byteOf.set(char, i + 128));

/** Characters that real writing puts right after an accented letter, as in « café ». */
const ORDINARY = new Set("\u00a0«»“”‘’…–—•");
const QUICK = /[\u00c2-\u00f4][\u0080-\uffff]/;

interface Found {
  start: number;
  end: number;
  char: string;
  /** Clear on its own. Otherwise it only counts next to another sequence. */
  sure: boolean;
}

function sequenceAt(text: string, start: number): Found | null {
  const lead = text.charCodeAt(start);
  if (lead < 0xc2 || lead > 0xf4) return null;
  const extra = lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3;
  let code = lead & (0x3f >> extra);
  let ordinary = true;
  for (let i = 1; i <= extra; i++) {
    const char = text[start + i];
    const byte = char === undefined ? undefined : byteOf.get(char);
    if (byte === undefined || byte > 0xbf) return null;
    code = (code << 6) | (byte & 0x3f);
    ordinary &&= ORDINARY.has(char);
  }
  const lowest = [0xa0, 0x800, 0x10000][extra - 1];
  if (code < lowest || code > 0x10ffff || (code >= 0xd800 && code < 0xe000)) return null;
  const rare = (lead > 0xc5 && lead < 0xe2) || ordinary;
  return { start, end: start + extra + 1, char: String.fromCodePoint(code), sure: lead < 0xc4 || !rare };
}

function once(text: string): string {
  if (!QUICK.test(text)) return text;
  const found: Found[] = [];
  for (let i = 0; i < text.length; i++) {
    const sequence = sequenceAt(text, i);
    if (!sequence) continue;
    found.push(sequence);
    i = sequence.end - 1;
  }
  let out = "";
  let at = 0;
  found.forEach((sequence, i) => {
    const { start, end, char, sure } = sequence;
    if (!sure && found[i - 1]?.end !== start && found[i + 1]?.start !== end) return;
    out += text.slice(at, start) + char;
    at = end;
  });
  return at ? out + text.slice(at) : text;
}

/** Undoes up to three rounds of damage, since files are often garbled more than once. */
export function repairGarbled(text: string): string {
  for (let round = 0; round < 3; round++) {
    const next = once(text);
    if (next === text) break;
    text = next;
  }
  return text;
}
