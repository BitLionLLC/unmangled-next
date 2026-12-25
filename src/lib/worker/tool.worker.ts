import type { ToolId } from "@/config/tools";
import { CancelledError, UserError } from "../errors";
import type { Context } from "../csv/source";
import { base64 } from "../tools/base64";
import { columns } from "../tools/columns";
import { compare } from "../tools/compare";
import { dates } from "../tools/dates";
import { duplicates } from "../tools/duplicates";
import { edi } from "../tools/edi";
import { encoding } from "../tools/encoding";
import { json } from "../tools/json";
import { jsontable } from "../tools/jsontable";
import { merge } from "../tools/merge";
import { shopify } from "../tools/shopify";
import { split } from "../tools/split";
import type { Tool } from "../tools/types";
import { xml } from "../tools/xml";
import { zeros } from "../tools/zeros";
import type { FromWorker, Request, ToWorker } from "./protocol";
import { zipFiles } from "./zip";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const registry = {
  split, zeros, columns, encoding, duplicates, merge, compare, dates, shopify,
  json, jsontable, xml, base64, edi850: edi("850"), edi810: edi("810"),
} satisfies Record<ToolId, unknown> as unknown as Record<ToolId, Tool<unknown, unknown, unknown, unknown>>;

/** The files being worked on. They live here, in memory, until the next ones replace them. */
let current: { tool: ToolId; files: File[]; state: unknown } | null = null;
const cancelled = new Set<number>();
let queue = Promise.resolve();

const send = (message: FromWorker) => scope.postMessage(message);

async function handle(request: Request, ctx: Context): Promise<unknown> {
  if (request.op === "zip") return zipFiles(request.files, request.summary, ctx);
  if (request.op === "analyze") {
    current = null;
    const { state, report } = await registry[request.tool].analyze(request.files[0], request.read, ctx, request.files);
    current = { tool: request.tool, files: request.files, state };
    return report;
  }
  if (current?.tool !== request.tool) throw new UserError("The file is no longer loaded. Choose it again to continue.");
  const tool = registry[request.tool];
  if (request.op === "preview") return tool.preview(current.state, request.options);
  return tool.run(current.files[0], current.state, request, ctx, current.files);
}

scope.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ("cancel" in data) {
    cancelled.add(data.cancel);
    return;
  }
  const { id, request } = data;
  let lastProgress = 0;
  const ctx: Context = {
    isCancelled: () => cancelled.has(id),
    progress(done, total) {
      const now = performance.now();
      if (now - lastProgress < 60) return;
      lastProgress = now;
      send({ id, type: "progress", done, total });
    },
  };
  queue = queue.then(async () => {
    try {
      if (ctx.isCancelled()) throw new CancelledError();
      send({ id, type: "done", result: await handle(request, ctx) });
    } catch (error) {
      if (error instanceof CancelledError) send({ id, type: "error", kind: "cancelled", message: "" });
      else if (error instanceof UserError) send({ id, type: "error", kind: "user", message: error.message });
      // The original message could quote file contents, so only fixed text leaves the worker.
      else
        send({
          id,
          type: "error",
          kind: "unexpected",
          message: "Something went wrong while reading this file. Your original is untouched. If the file is very large, close other tabs and try again.",
        });
    } finally {
      cancelled.delete(id);
    }
  });
};
