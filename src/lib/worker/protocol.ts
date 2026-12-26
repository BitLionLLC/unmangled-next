import type { ToolId } from "@/config/tools";
import type { ReadOptions } from "../csv/read";
import type { AnalyzeOptions, OutputFile } from "../tools/types";

export type { AnalyzeOptions };

/** Keeps a batch apart from the file on screen. */
export type Slot = "batch";

export type Request =
  | { op: "analyze"; tool: ToolId; files: File[]; read: AnalyzeOptions; slot?: Slot }
  | { op: "preview"; tool: ToolId; options: unknown; slot?: Slot }
  | { op: "run"; tool: ToolId; options: unknown; fileName: string; maxRows: number; slot?: Slot }
  | { op: "forget"; slot: Slot }
  /** Reads the headings and first rows of a CSV. */
  | { op: "peek"; blob: Blob; read: ReadOptions; rows: number }
  /** Finds the right tool. `alike` means the first file speaks for all of them. */
  | { op: "detect"; files: File[]; alike: boolean }
  | { op: "zip"; files: OutputFile[]; summary: string };

export type ToWorker = { id: number; request: Request } | { cancel: number };

export type FromWorker =
  | { id: number; type: "progress"; done: number; total: number }
  | { id: number; type: "done"; result: unknown }
  | { id: number; type: "error"; kind: "cancelled" | "user" | "unexpected"; message: string };
