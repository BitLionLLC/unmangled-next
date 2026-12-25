import type { ToolId } from "@/config/tools";
import type { ReadOptions } from "../csv/read";
import type { OutputFile } from "../tools/types";

/** Read options plus any extra a single tool needs before it can analyze. */
export type AnalyzeOptions = ReadOptions & { expected?: number };

export type Request =
  | { op: "analyze"; tool: ToolId; file: Blob; read: AnalyzeOptions }
  | { op: "preview"; tool: ToolId; options: unknown }
  | { op: "run"; tool: ToolId; options: unknown; fileName: string; maxRows: number }
  | { op: "zip"; files: OutputFile[]; summary: string };

export type ToWorker = { id: number; request: Request } | { cancel: number };

export type FromWorker =
  | { id: number; type: "progress"; done: number; total: number }
  | { id: number; type: "done"; result: unknown }
  | { id: number; type: "error"; kind: "cancelled" | "user" | "unexpected"; message: string };
