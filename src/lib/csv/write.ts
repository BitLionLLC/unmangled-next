/**
 * A spreadsheet can run a cell as a formula when it starts with one of these characters.
 * Without a letter, "=" or "@" there is nothing to call or refer to, so "-5" and
 * "+1 555 0100" are left alone.
 */
export function isFormulaLike(value: string): boolean {
  const first = value.charCodeAt(0);
  if (first === 61 || first === 64) return value.length > 1; // = @
  if (first !== 43 && first !== 45 && first !== 9 && first !== 13) return false; // + - tab CR
  return /[\p{L}=@]/u.test(value);
}

export const escapeFormula = (value: string) => (isFormulaLike(value) ? `'${value}` : value);

export function csvCell(value: string, delimiter: string): string {
  return /["\r\n]/.test(value) || value.includes(delimiter) || /^\s|\s$/.test(value)
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}

export const csvRow = (cells: string[], delimiter: string) => cells.map((c) => csvCell(c, delimiter)).join(delimiter);

export function utf8Length(text: string): number {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) continue;
    if (code < 0x800) bytes += 1;
    else if (code >= 0xd800 && code < 0xdc00 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 2;
      i++;
    } else bytes += 2;
  }
  return bytes;
}

/** Collects text into a Blob in pieces, so the browser can keep large results out of memory. */
export class TextBlob {
  private parts: Blob[] = [];
  private pending: string[] = [];
  private pendingLength = 0;
  rows = 0;

  constructor(bom: boolean) {
    if (bom) this.write("\uFEFF");
  }

  write(text: string) {
    this.pending.push(text);
    this.pendingLength += text.length;
    if (this.pendingLength > 2_000_000) this.flush();
  }

  private flush() {
    if (!this.pending.length) return;
    this.parts.push(new Blob([this.pending.join("")]));
    this.pending = [];
    this.pendingLength = 0;
  }

  finish(type = "text/csv;charset=utf-8"): Blob {
    this.flush();
    return new Blob(this.parts, { type });
  }
}

/** Copies a string out of the megabyte it was sliced from, so keeping it doesn't keep that megabyte. */
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
export const detach = (text: string) => decoder.decode(encoder.encode(text));
