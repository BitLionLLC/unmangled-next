import type { ToolId } from "@/config/tools";

/** Carries a file from one tool to the next in memory. Gone on reload, by design. */
let waiting: { to: ToolId; file: File } | null = null;

export function handOff(to: ToolId, file: File) {
  waiting = { to, file };
}

export function takeHandOff(tool: ToolId): File | null {
  if (waiting?.to !== tool) return null;
  const { file } = waiting;
  waiting = null;
  return file;
}
