import { formatCount, plural } from "../format";
import { at, documentTypes, explain, groupTypes, nameOf, type Reading } from "./labels";
import type { EdiCheck, EdiLine, EdiNote, Parsed } from "./types";
import type { Transaction } from "./x12";

const REJECTED = ["R", "M", "W", "X"];

/** Reads a 997: which documents the other side accepted, and what it found wrong with the rest. */
export function readAnswer(source: Transaction): Parsed {
  const facts: Reading[] = [];
  const lines: EdiLine[] = [];
  const statuses: string[] = [];
  const checks: EdiCheck[] = [];
  const notes: EdiNote[] = [];
  let number = "";
  let group: string[] | null = null;
  let line: EdiLine | null = null;
  let where = "";

  const wrong = (text: string) => {
    if (line) line.extra["What’s wrong"] = [line.extra["What’s wrong"], text].filter(Boolean).join("; ");
    else notes.push({ tone: "problem", text: `${text}.` });
  };
  for (const segment of source.segments) {
    const { tag, values } = segment;
    const value = (i: number) => at(segment, i);
    const { name, readings } = explain(tag, values);
    const errors = (from: number) => values.slice(from).flatMap((v, i) => (v.trim() ? [readings.find((r) => r.label === "Error" && r.position === from + i)?.value ?? v.trim()] : []));
    switch (tag) {
      case "AK1":
        number = value(2);
        facts.push({ label: "Documents in the group", value: nameOf(groupTypes, value(1)), known: Object.hasOwn(groupTypes, value(1)) });
        if (value(3)) facts.push({ label: "X12 version", value: value(3), known: true });
        break;
      case "AK2":
        line = {
          line: String(lines.length + 1), quantity: "", unit: "", price: "", amount: "", ids: [], description: "", more: "",
          extra: { "Document type": Object.hasOwn(documentTypes, value(1)) ? `${value(1)}, ${documentTypes[value(1)]}` : value(1), "Control number": value(2), Answer: "No answer given", "What’s wrong": "" },
        };
        lines.push(line);
        statuses.push("");
        break;
      case "AK3":
        where = `${value(1)}, segment ${value(2)} of the document`;
        // Code 8 only says that the details follow.
        if (value(4) !== "8") wrong(`${where}: ${errors(4).join(", ") || "has an error"}`);
        break;
      case "AK4":
        wrong(`${where ? `${where}: ` : ""}value ${value(1)} ${errors(3)[0] ?? "has an error"}${value(4) ? ` (“${value(4)}”)` : ""}`);
        break;
      case "AK5":
        if (!line) break;
        statuses[statuses.length - 1] = value(1);
        line.extra.Answer = readings[0]?.value ?? "";
        // "Has errors in its segments" adds nothing to a list of them.
        for (const [i, text] of errors(2).entries()) if (value(2 + i) !== "5" || !line.extra["What’s wrong"]) wrong(text);
        line = null;
        where = "";
        break;
      case "AK9":
        line = null;
        group = values.map((v) => v.trim());
        facts.push(...readings.filter((r) => r.label !== "Error"));
        for (const text of errors(5)) wrong(`The whole group: ${text}`);
        break;
      default:
        facts.push(name === null ? { label: tag, value: segment.raw, known: false } : { label: name, value: readings.map((r) => r.value).join(" "), known: true });
    }
  }

  const [, status = "", included = "", received = "", accepted = ""] = group ?? [];
  if (included && received) checks.push({ label: "Documents sent and received", stated: included, found: received, agrees: Number(included) === Number(received) });
  // Some systems list only the documents that have errors, so there's nothing to count then.
  if (accepted && lines.length === Number(received)) {
    const found = statuses.filter((s) => ["A", "E"].includes(s)).length;
    checks.push({ label: "Documents accepted", stated: accepted, found: String(found), agrees: Number(accepted) === found });
  }
  if (!group) notes.push({ tone: "problem", text: "There’s no AK9 line, which gives the answer for the whole group, so part of this acknowledgment may be missing." });

  const listed = statuses.filter((s) => REJECTED.includes(s)).length;
  const total = Math.max(Number(received) || 0, lines.length);
  const rejected = REJECTED.includes(status) ? total : Math.max(listed, accepted ? total - Number(accepted) : 0);
  const flawed = statuses.filter((s) => s === "E").length;
  const known = status !== "" || statuses.some(Boolean);
  return {
    number: number || `Control number ${source.control}`,
    facts: facts.filter((f) => f.value), parties: [], lines, adjustments: [], checks, currency: "", source, notes,
    answered: known ? { total, rejected, flawed } : undefined,
    verdict: null,
  };
}

/** One sentence for all the acknowledgments in a file. */
export function sayAnswered(all: Parsed["answered"][]): string | null {
  if (!all.length || all.some((a) => !a)) return null;
  const [total, rejected, flawed] = (["total", "rejected", "flawed"] as const).map((key) => all.reduce((sum, a) => sum + a![key], 0));
  if (!total) return null;
  if (rejected) return total === rejected ? `${total === 1 ? "The document was" : `All ${formatCount(total)} documents were`} rejected.` : `${formatCount(rejected)} of ${plural(total, "document")} ${rejected === 1 ? "was" : "were"} rejected.`;
  return `${total === 1 ? "The document was" : `All ${formatCount(total)} documents were`} accepted${flawed ? `, but ${total === 1 ? "it has" : `${formatCount(flawed)} ${flawed === 1 ? "has" : "have"}`} errors` : ""}.`;
}
