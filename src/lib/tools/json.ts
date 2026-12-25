import { TextBlob } from "../csv/write";
import type { Context } from "../csv/source";
import { lineFinder, pauser, readDocument } from "../document";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { type Edit, type Problem, readLoose, relayout } from "../json/loose";
import type { DocumentFacts, Tool } from "./types";

export interface JsonReport {
  facts: DocumentFacts;
  valid: boolean;
  /** How many places each kind of problem was found in. */
  problems: Partial<Record<Problem, number>>;
  first: { line: number; column: number; problem: Problem } | null;
  /** Values in the file, when there is more than one. */
  separate: number;
  repeatedKeys: number;
  /** Where the repair had to give up. */
  stuck: { line: number; column: number } | null;
}

export interface JsonOptions {
  layout: "keep" | "pretty" | "compact";
  /** NaN, Infinity, and undefined become null, or the same word as text. */
  words: "null" | "text";
  /** 007 becomes "007", or 7. */
  zeros: "text" | "number";
  /** How many changes to list. */
  show: number;
}

export interface JsonChange {
  line: number;
  column: number;
  problem: Problem;
  lead: string;
  was: string;
  now: string;
  tail: string;
}

export interface JsonPreview {
  changes: JsonChange[];
  total: number;
  /** The start of the file, when there is nothing to change. */
  start: string;
}

interface JsonState {
  text: string;
  edits: Edit[];
  find: ReturnType<typeof lineFinder>;
  valid: boolean;
  stuck: boolean;
}

const replacement = (edit: Edit, options: JsonOptions) =>
  edit.other !== undefined && ((edit.problem === "notANumber" && options.words === "text") || (edit.problem === "leadingZero" && options.zeros === "number")) ? edit.other : edit.text;

async function repaired(text: string, edits: Edit[], options: JsonOptions, ctx: Context, write: (part: string) => void) {
  const pause = pauser(ctx);
  let at = 0;
  let count = 0;
  for (const edit of edits) {
    write(text.slice(at, edit.start) + replacement(edit, options));
    at = edit.end;
    if ((++count & 0xfff) === 0) await pause();
  }
  write(text.slice(at));
}

const firstChoices: JsonOptions = { layout: "keep", words: "null", zeros: "text", show: 100 };

export const json: Tool<JsonState, JsonReport, JsonOptions, JsonPreview> = {
  async analyze(blob, read, ctx) {
    const { text, encoding, encodingGuessed } = await readDocument(blob, read.encoding, ctx, "JSON");
    const { edits, values, repeatedKeys, stuck: stuckAt } = await readLoose(text, ctx);
    const find = lineFinder(text);
    let stuck = stuckAt === null ? null : find(stuckAt);
    if (!stuck && edits.length) {
      // The repair must read as valid JSON to a parser that knows nothing about it.
      const parts: string[] = [];
      await repaired(text, edits, firstChoices, ctx, (part) => parts.push(part));
      try {
        JSON.parse(parts.join(""));
      } catch {
        stuck = find(edits[0].start);
      }
    }
    const problems: JsonReport["problems"] = {};
    for (const { problem } of edits) problems[problem] = (problems[problem] ?? 0) + 1;
    const lines = find(text.length).line;
    const first = edits[0] ? { ...find(edits[0].start), problem: edits[0].problem } : null;
    return {
      state: { text, edits, find, valid: !edits.length && !stuck, stuck: stuck !== null },
      report: {
        facts: { bytes: blob.size, about: plural(lines, "line"), encoding, encodingGuessed },
        valid: !edits.length && !stuck,
        problems,
        first,
        separate: values.length > 1 ? values.length : 0,
        repeatedKeys,
        stuck,
      },
    };
  },

  preview({ text, edits, find }, options) {
    return {
      changes: edits.slice(0, options.show).map((edit) => {
        const { start, end, problem } = edit;
        const lineStart = start ? text.lastIndexOf("\n", start - 1) + 1 : 0;
        const from = Math.max(lineStart, start - 40);
        const lineEnd = text.indexOf("\n", end) < 0 ? text.length : text.indexOf("\n", end);
        return {
          ...find(start),
          problem,
          lead: `${from > lineStart ? "…" : ""}${text.slice(from, start)}`,
          was: text.slice(start, Math.min(end, start + 300)),
          now: replacement(edit, options).slice(0, 300),
          tail: `${text.slice(end, Math.min(lineEnd, end + 40))}${lineEnd > end + 40 ? "…" : ""}`,
        };
      }),
      total: edits.length,
      start: edits.length ? "" : text.slice(0, 1500),
    };
  },

  async run(_blob, { text, edits, stuck }, { options, fileName }, ctx) {
    if (stuck) throw new UserError("This file has a problem that can't be repaired safely, so there is nothing to download.");
    const out = new TextBlob(false);
    if (options.layout === "keep") await repaired(text, edits, options, ctx, (part) => out.write(part));
    else {
      const parts: string[] = [];
      await repaired(text, edits, options, ctx, (part) => parts.push(part));
      await relayout(parts.join(""), options.layout === "pretty", (part) => out.write(part), ctx);
    }
    const guesses = edits.filter((e) => ["notANumber", "missingValue", "endsEarly", "unclosedText", "wrongBracket", "extraBracket"].includes(e.problem)).length;
    return {
      files: [{ name: `${baseName(fileName)}-fixed.json`, blob: out.finish("application/json"), rows: null }],
      summary: {
        read: 0, changed: 0, removed: 0, skipped: 0, written: 0,
        counts: [["Changes made", edits.length], ["Changes to check", guesses]],
        notes: [
          options.layout === "keep" ? "Everything outside those changes is exactly as it was." : "Spacing and line breaks were rewritten. Numbers and text were not.",
          "The result was checked and is valid JSON.",
          ...(guesses ? ["Some changes had more than one possible answer. Look at them in the preview before you rely on this file."] : []),
        ],
      },
    };
  },
};
