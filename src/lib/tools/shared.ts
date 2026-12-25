import { plural } from "../format";
import type { FileFacts } from "./types";

export const encodingNames = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16",
  "utf-16be": "UTF-16 (big endian)",
  "windows-1252": "Windows-1252",
} as const;

/** Notes about reading and rewriting that apply whichever tool is used. */
export function conversionNotes(facts: FileFacts): string[] {
  const notes: string[] = [];
  if (facts.encoding !== "utf-8")
    notes.push(`Text was converted from ${encodingNames[facts.encoding]} to UTF-8.`);
  if (facts.blankLines) notes.push(`${plural(facts.blankLines, "blank line")} left out.`);
  return notes;
}

export const freeLimitNote = (left: number) =>
  `${plural(left, "row")} not included because the free download stops at a set number of rows.`;
