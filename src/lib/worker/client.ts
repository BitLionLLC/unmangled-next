import { CancelledError, UserError } from "../errors";
import type { FromWorker, Request, ToWorker } from "./protocol";

interface Job {
  resolve(value: unknown): void;
  reject(error: Error): void;
  onProgress?(fraction: number): void;
}

let worker: Worker | null = null;
let nextId = 1;
const jobs = new Map<number, Job>();

/** Starts the worker early, so a tool still works if the connection drops afterwards. */
export function warmWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./tool.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    const job = jobs.get(data.id);
    if (!job) return;
    if (data.type === "progress") return job.onProgress?.(data.total ? data.done / data.total : 0);
    jobs.delete(data.id);
    if (data.type === "done") job.resolve(data.result);
    else job.reject(data.kind === "cancelled" ? new CancelledError() : new UserError(data.message));
  };
  worker.onerror = (event) => {
    event.preventDefault();
    worker?.terminate();
    worker = null;
    const failed = [...jobs.values()];
    jobs.clear();
    for (const job of failed)
      job.reject(new UserError("The file reader stopped, most likely because this device ran out of memory. Your original file is untouched. Reload the page and try a smaller file."));
  };
  return worker;
}

export interface Running<T> {
  promise: Promise<T>;
  cancel(): void;
}

export function request<T>(body: Request, onProgress?: (fraction: number) => void): Running<T> {
  const id = nextId++;
  const target = warmWorker();
  const promise = new Promise<T>((resolve, reject) => {
    jobs.set(id, { resolve: resolve as (value: unknown) => void, reject, onProgress });
  });
  target.postMessage({ id, request: body } satisfies ToWorker);
  return {
    promise,
    cancel() {
      const job = jobs.get(id);
      if (!job) return;
      // Answer at once; the worker stops at its next pause.
      jobs.delete(id);
      target.postMessage({ cancel: id } satisfies ToWorker);
      job.reject(new CancelledError());
    },
  };
}
