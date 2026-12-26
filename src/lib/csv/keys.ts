/** Two 32-bit hashes of a string (the public-domain cyrb53 mix). */
export function mix(text: string, seed: number): [number, number] {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [a >>> 0, b >>> 0];
}

/**
 * A short stand-in for a value, so millions can be held at once. Up to 12 characters it
 * is the value itself. Longer ones become 128 bits, where a chance match is far less
 * likely than a hardware error. Those aren't valid text, so never encode or `detach` them.
 */
export function compactKey(text: string): string {
  if (text.length <= 12) return text;
  const words = [...mix(text, 0), ...mix(text, 0x9e3779b9)];
  return `\0${String.fromCharCode(...words.flatMap((w) => [w >>> 16, w & 0xffff]))}`;
}

export interface Matching {
  trim?: boolean;
  ignoreCase?: boolean;
}

export const normalizer = ({ trim, ignoreCase }: Matching) => (value: string) => {
  if (trim) value = value.trim();
  return ignoreCase ? value.toLowerCase() : value;
};

/** One key for several cells, or null when they are all blank. Lengths keep "a|bc" and "ab|c" apart. */
export function rowKey(cells: string[], columns: number[], normalize: (v: string) => string): string | null {
  let key = "";
  let blank = true;
  for (const column of columns) {
    const value = normalize(cells[column] ?? "");
    if (blank && value.trim()) blank = false;
    key += columns.length === 1 ? value : `${value.length}:${value}`;
  }
  return blank ? null : compactKey(key);
}

/** A list of whole numbers that stays compact however long it grows. */
export class IntList {
  private data = new Int32Array(1 << 12);
  length = 0;
  push(value: number) {
    if (this.length === this.data.length) {
      const bigger = new Int32Array(this.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = value;
  }
  at = (index: number) => this.data[index];
  set(index: number, value: number) {
    this.data[index] = value;
  }
}
