import type { Context } from "../csv/source";
import { CancelledError, UserError } from "../errors";
import { createHandler } from "./handle";
import type { FromWorker, ToWorker } from "./protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const handle = createHandler();
const cancelled = new Set<number>();
let queue = Promise.resolve();

const send = (message: FromWorker) => scope.postMessage(message);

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
