import type { Context } from "../csv/source";
import { CancelledError, UserError } from "../errors";

/** One file inside a ZIP. */
export interface Entry {
  offset: number;
  packed: number;
  size: number;
  method: number;
}

export interface Archive {
  entries: Map<string, Entry>;
  /** The ZIP's table of contents. It holds a checksum of every file, so it identifies the content. */
  index: Uint8Array;
}

const DAMAGED = "This Excel workbook is damaged or incomplete. Open it in Excel, save a new copy, and try that one.";
export const damaged = () => new UserError(DAMAGED);

/** Reads a ZIP's table of contents, which is at its end. Null when the file isn't a readable ZIP. */
export async function openZip(blob: Blob): Promise<Archive | null> {
  if (blob.size < 22) return null;
  const head = new DataView(await blob.slice(0, 4).arrayBuffer());
  if (head.getUint32(0, true) !== 0x04034b50) return null;
  // The last record can be followed by a comment of up to 65,535 bytes.
  const from = Math.max(0, blob.size - 65_557);
  const tail = new DataView(await blob.slice(from).arrayBuffer());
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) return null;
  const count = tail.getUint16(at + 10, true);
  const size = tail.getUint32(at + 12, true);
  const start = tail.getUint32(at + 16, true);
  if (start + size > blob.size) return null;
  const index = new Uint8Array(await blob.slice(start, start + size).arrayBuffer());
  const view = new DataView(index.buffer);
  const entries = new Map<string, Entry>();
  const names = new TextDecoder();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > index.length || view.getUint32(p, true) !== 0x02014b50) return null;
    const [name, extra, comment] = [28, 30, 32].map((o) => view.getUint16(p + o, true));
    entries.set(names.decode(index.subarray(p + 46, p + 46 + name)).replaceAll("\\", "/"), {
      method: view.getUint16(p + 10, true),
      packed: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      offset: view.getUint32(p + 42, true),
    });
    p += 46 + name + extra + comment;
  }
  return { entries, index };
}

/** Unpacks one file as text, piece by piece. */
export async function* readEntry(blob: Blob, entry: Entry, ctx: Context, most: number): AsyncGenerator<string> {
  const header = new DataView(await blob.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50 || ![0, 8].includes(entry.method)) throw damaged();
  const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const packed = blob.slice(start, start + entry.packed).stream();
  const stream: ReadableStream<Uint8Array> = entry.method === 0 ? packed : packed.pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let done = 0;
  try {
    for (;;) {
      const part = await reader.read().catch(() => {
        throw damaged();
      });
      if (part.done) break;
      if (ctx.isCancelled()) throw new CancelledError();
      done += part.value.length;
      // Counted here, because a ZIP can claim any size.
      if (done > most) throw new UserError("This workbook is too large to open in a browser. Save the sheet as a CSV and open that.");
      yield decoder.decode(part.value, { stream: true });
      ctx.progress(Math.min(done, entry.size), entry.size);
    }
    const rest = decoder.decode();
    if (rest) yield rest;
  } finally {
    void reader.cancel().catch(() => {});
  }
}
