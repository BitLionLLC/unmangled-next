import type { Context } from "../csv/source";
import { pauser } from "../document";
import { UserError } from "../errors";

export interface Segment {
  tag: string;
  /** Values by position: values[1] is the first one after the tag. */
  values: string[];
  /** Counted from the start of the file. */
  position: number;
  raw: string;
}

export interface Delimiters {
  element: string;
  component: string;
  segment: string;
  repeat: string | null;
}

export interface Transaction {
  type: string;
  control: string;
  sender: string;
  receiver: string;
  /** Between ST and SE, without either. */
  segments: Segment[];
  delimiters: Delimiters;
}

export interface Interchange {
  transactions: Transaction[];
  delimiters: Delimiters[];
  /** Counts and control numbers that don't add up. */
  problems: string[];
  segments: number;
}

const visible = (c: string) => ({ "\n": "a line break", "\r": "a line break", "\t": "a tab", "\u001c": "an invisible character", "\u001d": "an invisible character", "\u001e": "an invisible character", "\u001f": "an invisible character" })[c] ?? c;
export const describe = (d: Delimiters) => `${visible(d.element)} between values and ${visible(d.segment)} after each segment`;

/** The delimiters aren't fixed: every file states its own in the ISA line it starts with. */
function readDelimiters(text: string, at: number): Delimiters {
  const element = text[at + 3];
  if (!element || /[A-Za-z0-9\s]/.test(element)) throw new UserError("The ISA line at the start of this file is damaged, so the separators it uses can't be read.");
  // Count values instead of characters, because padding spaces are often lost in emails.
  let from = at + 3;
  const starts: number[] = [];
  for (let n = 0; n < 16; n++) {
    starts.push(from + 1);
    from = text.indexOf(element, from + 1);
    if (from < 0 && n < 15) break;
  }
  const last = starts[15];
  if (starts.length < 16 || last - at > 200) throw new UserError("The ISA line at the start of this file is incomplete. It should hold 16 values.");
  const component = text[last];
  let segment = text[last + 1];
  if (segment === "\r" && text[last + 2] === "\n") segment = "\n";
  if (!component || !segment || /[A-Za-z0-9]/.test(segment)) throw new UserError("The ISA line at the start of this file is damaged, so the separators it uses can't be read.");
  const repeat = text.slice(starts[10], starts[11] - 1);
  return { element, component, segment, repeat: /^[^A-Za-z0-9\s]$/.test(repeat) ? repeat : null };
}

/** Splits a file into its documents. Handles several envelopes, each with its own separators. */
export async function readX12(text: string, ctx: Context): Promise<Interchange> {
  const pause = pauser(ctx);
  let at = text.search(/\S/);
  if (!text.startsWith("ISA", at)) {
    if (/^(GS|ST)[^A-Za-z0-9]/.test(text.slice(at, at + 3)))
      throw new UserError("This file starts partway through. An X12 file begins with an ISA line that says which separators it uses. Ask for the complete file, or copy it again from the first line.");
    if (/^UN[AB]/.test(text.slice(at, at + 3))) throw new UserError("This is an EDIFACT file. This tool reads X12 files, which start with ISA.");
    throw new UserError("This doesn't look like an X12 EDI file. Those start with the letters ISA.");
  }
  const result: Interchange = { transactions: [], delimiters: [], problems: [], segments: 0 };
  const { problems, transactions } = result;
  let d!: Delimiters;
  let isa: Segment | null = null;
  let groups = 0;
  let inGroup = 0;
  let open: Transaction | null = null;
  let position = 0;
  let sender = "";
  let receiver = "";

  while (at < text.length) {
    while (/\s/.test(text[at] ?? "")) at++;
    if (at >= text.length) break;
    if (!isa) {
      if (!text.startsWith("ISA", at)) {
        problems.push("There is extra text after the end of the last envelope. It was not read.");
        break;
      }
      d = readDelimiters(text, at);
      if (!result.delimiters.some((other) => describe(other) === describe(d))) result.delimiters.push(d);
      groups = 0;
    }
    let end = text.indexOf(d.segment, at);
    if (end < 0) end = text.length;
    const raw = text.slice(at, end).trimEnd();
    at = end + 1;
    if (!raw) continue;
    const values = raw.split(d.element);
    const segment: Segment = { tag: values[0].trim(), values, position: ++position, raw };
    if ((position & 0xfff) === 0) {
      ctx.progress(at, text.length);
      await pause();
    }
    switch (segment.tag) {
      case "ISA":
        if (isa) problems.push("An envelope has no IEA line at its end, so part of the file may be missing.");
        isa = segment;
        sender = values[6]?.trim() ?? "";
        receiver = values[8]?.trim() ?? "";
        break;
      case "GS":
        groups++;
        inGroup = 0;
        break;
      case "ST":
        if (open) problems.push(`Document ${open.control || transactions.length} has no SE line at its end, so part of it may be missing.`);
        open = { type: values[1]?.trim() ?? "", control: values[2]?.trim() ?? "", sender, receiver, segments: [], delimiters: d };
        transactions.push(open);
        inGroup++;
        break;
      case "SE":
        if (!open) {
          problems.push("An SE line has no matching ST line.");
          break;
        }
        if (Number(values[1]) !== open.segments.length + 2) problems.push(`Document ${open.control} says it has ${values[1] || "no"} segments, but ${open.segments.length + 2} were found.`);
        if ((values[2]?.trim() ?? "") !== open.control) problems.push(`Document ${open.control} ends with a different control number than it starts with.`);
        open = null;
        break;
      case "GE":
        if (Number(values[1]) !== inGroup) problems.push(`A group says it has ${values[1] || "no"} documents, but ${inGroup} were found.`);
        break;
      case "IEA":
        if (Number(values[1]) !== groups) problems.push(`An envelope says it has ${values[1] || "no"} groups, but ${groups} were found.`);
        if (values[2]?.trim() !== isa?.values[13]?.trim()) problems.push("An envelope ends with a different control number than it starts with.");
        isa = null;
        break;
      default:
        if (open) open.segments.push(segment);
        else problems.push(`A line starting with “${segment.tag.slice(0, 5)}” is outside any document, so it was not used.`);
    }
  }
  if (open) problems.push(`Document ${open.control} has no SE line at its end, so part of it may be missing.`);
  if (isa) problems.push("The file has no IEA line at its end, so part of it may be missing.");
  result.segments = position;
  return result;
}
