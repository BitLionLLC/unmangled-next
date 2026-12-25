import { Zip, ZipDeflate } from "fflate";
import type { OutputFile } from "../tools/types";
import { type Context, readBytes } from "../csv/source";

export async function zipFiles(files: OutputFile[], summary: string, ctx: Context): Promise<Blob> {
  const parts: Blob[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error) failure = error;
    else parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  const all = [...files.map((f) => ({ name: f.name, blob: f.blob })), { name: "summary.txt", blob: new Blob([summary]) }];
  const total = all.reduce((sum, f) => sum + f.blob.size, 0);
  let done = 0;
  for (const { name, blob } of all) {
    const entry = new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    for await (const bytes of readBytes(blob, { isCancelled: ctx.isCancelled, progress: () => {} })) {
      entry.push(bytes);
      ctx.progress((done += bytes.length), total);
    }
    entry.push(new Uint8Array(0), true);
    if (failure) throw failure;
  }
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
