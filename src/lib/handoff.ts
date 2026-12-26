import type { ToolId } from "@/config/tools";
import type { Step } from "./recipes/steps";

/** Carries files from one page to the next in memory. Gone on reload, by design. */
interface HandOff {
  to: ToolId;
  files: File[];
  /** Another tool made this file, so it is newer than a file that joins it. */
  made: boolean;
  /** The steps that made this file, so the whole chain can be saved as a recipe. */
  steps: Step[];
  /** Why the home page picked this tool. */
  why: string | null;
}
let waiting: HandOff | null = null;

export function handOff(to: ToolId, files: File[], { made = false, steps = [], why = null }: Partial<Omit<HandOff, "to" | "files">> = {}) {
  waiting = { to, files, made, steps, why };
}

export function takeHandOff(tool: ToolId): HandOff | null {
  if (waiting?.to !== tool) return null;
  const taken = waiting;
  waiting = null;
  return taken;
}
