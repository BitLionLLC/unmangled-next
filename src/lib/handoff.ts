import type { ToolId } from "@/config/tools";
import type { Step } from "./recipes/steps";

/** Carries a file from one tool to the next in memory. Gone on reload, by design. */
interface HandOff {
  to: ToolId;
  file: File;
  /** The steps that made this file, so the whole chain can be saved as a recipe. */
  steps: Step[];
}
let waiting: HandOff | null = null;

export function handOff(to: ToolId, file: File, steps: Step[]) {
  waiting = { to, file, steps };
}

export function takeHandOff(tool: ToolId): HandOff | null {
  if (waiting?.to !== tool) return null;
  const taken = waiting;
  waiting = null;
  return taken;
}
