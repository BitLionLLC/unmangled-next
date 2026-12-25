import type { Context, Encoding } from "./source";
import { readBytes } from "./source";

/** Lines that contain bytes outside plain ASCII: the only ones that say anything about the encoding. */
export async function accentedLines(blob: Blob, ctx: Context, most = 64_000): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const bytes of readBytes(blob, ctx)) {
    for (let i = 0; i < bytes.length && size < most; i++) {
      if (bytes[i] < 0x80) continue;
      const start = Math.max(bytes.lastIndexOf(10, i) + 1, i - 2000);
      let end = bytes.indexOf(10, i);
      if (end < 0) end = bytes.length;
      parts.push(bytes.slice(start, Math.min(end + 1, i + 4000)));
      size += parts[parts.length - 1].length;
      i = end;
    }
    if (size >= most) break;
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const share = (text: string, pattern: RegExp) => {
  const special = text.match(/[^\x00-\x7f]/g)?.length ?? 0;
  return special ? (text.match(pattern)?.length ?? 0) / special : 0;
};

function strict(bytes: Uint8Array, encoding: Encoding): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * A best guess for text that isn't UTF-8. Nothing in such a file proves its encoding, so
 * the visitor is always asked to check the result.
 */
export function guessLegacy(bytes: Uint8Array): Encoding {
  let high = 0;
  let runs = 0;
  let evenRuns = 0;
  let asUtf8 = 0;
  let macLetters = 0;
  let latinLetters = 0;
  const letter = (b: number | undefined) => b !== undefined && ((b >= 65 && b <= 90) || (b >= 97 && b <= 122));
  for (let i = 0; i < bytes.length; ) {
    if (bytes[i] < 0x80) {
      i++;
      continue;
    }
    let end = i;
    while (end < bytes.length && bytes[end] >= 0x80) end++;
    runs++;
    high += end - i;
    if ((end - i) % 2 === 0) evenRuns++;
    if (strict(bytes.subarray(i, end), "utf-8") !== null) asUtf8 += end - i;
    if (end - i === 1 && (letter(bytes[i - 1]) || letter(bytes[end]))) {
      if (bytes[i] < 0xa0) macLetters++;
      else if (bytes[i] >= 0xc0) latinLetters++;
    }
    i = end;
  }
  // Mostly UTF-8 with a few stray lines. Reading it as Windows-1252 loses nothing, and
  // the garbled-text repair then restores the UTF-8 part.
  if (asUtf8 > high / 2) return "windows-1252";

  const japanese = strict(bytes, "shift_jis");
  if (japanese && share(japanese, /[\u3040-\u30ff]/g) > 0.2) return "shift_jis";
  if (high / runs >= 1.8) {
    const korean = strict(bytes, "euc-kr");
    if (korean && share(korean, /[\uac00-\ud7a3]/g) > 0.5) return "euc-kr";
    const cyrillic = new TextDecoder("windows-1251").decode(bytes);
    if (share(cyrillic, /[а-яё]/g) > 0.6)
      // Greek accented vowels sit where Cyrillic has capitals, so they'd appear mid-word.
      return share(cyrillic, /(?<=[а-я])[Ь-Я]/g) > 0.05 ? "windows-1253" : "windows-1251";
    if (evenRuns === runs && strict(bytes, "gb18030")) return "gb18030";
    if (strict(bytes, "big5")) return "big5";
  }
  return macLetters > latinLetters ? "macintosh" : "windows-1252";
}
