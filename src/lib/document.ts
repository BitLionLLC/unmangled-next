import { limits } from "@/config/site";
import { type Context, detectEncoding, type Encoding, readText } from "./csv/source";
import { CancelledError, UserError } from "./errors";
import { formatBytes } from "./format";

/** Lets a cancel land during long work that never waits for the file. */
export function pauser(ctx: Context) {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 40) return;
    await new Promise((resolve) => setTimeout(resolve));
    if (ctx.isCancelled()) throw new CancelledError();
    last = performance.now();
  };
}

export async function chooseEncoding(blob: Blob, chosen: Encoding | undefined, ctx: Context, wanted: string) {
  if (!blob.size) throw new UserError("This file is empty.");
  const found = await detectEncoding(blob, ctx, wanted);
  return { encoding: chosen ?? found.encoding, encodingGuessed: found.guessed && !chosen };
}

/** Reads a whole text file that isn't a CSV. */
export async function readDocument(blob: Blob, chosen: Encoding | undefined, ctx: Context, wanted: string) {
  if (blob.size > limits.documentBytes)
    throw new UserError(`This file is ${formatBytes(blob.size)}. This tool holds the whole file in memory, so it stops at ${formatBytes(limits.documentBytes)}.`);
  const how = await chooseEncoding(blob, chosen, ctx, wanted);
  const parts: string[] = [];
  for await (const part of readText(blob, how.encoding, ctx)) parts.push(part);
  const text = parts.join("");
  if (!text.trim()) throw new UserError("This file is empty.");
  return { text, ...how };
}

/** Finds the line and column of positions in a text. Both start at 1. */
export function lineFinder(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) starts.push(i + 1);
  }
  return (position: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= position) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: position - starts[low] + 1 };
  };
}
