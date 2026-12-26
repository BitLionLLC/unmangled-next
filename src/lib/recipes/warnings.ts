import type { ToolId } from "@/config/tools";
import { formatCount, plural } from "../format";
import type { BankReport } from "../tools/bank";
import { type Base64Report, withArticle } from "../tools/base64";
import type { DuplicatesReport } from "../tools/duplicates";
import type { EdiReport } from "../tools/edi";
import type { JsonReport } from "../tools/json";
import type { JsonTableReport } from "../tools/jsontable";
import type { MaskReport } from "../tools/mask";
import type { NumbersReport } from "../tools/numbers";
import { columnName, encodingNames } from "../tools/shared";
import type { ShopifyReport } from "../tools/shopify";
import type { SplitReport } from "../tools/split";
import type { DocumentFacts, FileFacts } from "../tools/types";
import type { XmlReport } from "../tools/xml";
import type { ZerosReport } from "../tools/zeros";

type Warnings = (string | false | null)[];

const uneven = (rows: number) => rows > 0 && `${plural(rows, "row")} ${rows === 1 ? "has" : "have"} a different number of columns than the header, and ${rows === 1 ? "was" : "were"} copied that way.`;
const twice = (n: number) => n > 0 && `${plural(n, "name")} ${n === 1 ? "appears" : "appear"} twice in the same object.`;

const edi = (r: EdiReport): Warnings => [
  ...r.problems,
  ...r.notes.map((note) => note.text),
  r.mismatched.length > 0 && `The totals don’t match the lines in ${r.mismatched.slice(0, 5).map((i) => r.documents[i].number).join(", ")}${r.mismatched.length > 5 ? " and others" : ""}.`,
  r.others.length > 0 && `Documents of another type were left out: ${r.others.map((o) => `${formatCount(o.count)} of type ${o.type}`).join(", ")}.`,
  r.unknownCodes > 0 && `${plural(r.unknownCodes, "code")} without a label here ${r.unknownCodes === 1 ? "is" : "are"} shown as in the file.`,
];

const found = {
  split: (r: SplitReport): Warnings => [r.unclosedQuotes > 0 && `A quotation mark is never closed on line ${formatCount(r.firstUnclosedLine)}, so rows near it may be wrong.`, uneven(r.unevenRows)],
  zeros: (r: ZerosReport): Warnings => [
    r.lostRows > 0 && `${plural(r.lostRows, "row")} ${r.lostRows === 1 ? "holds a value" : "hold values"} like 1.23457E+14. The missing digits aren’t in this file, so they can’t be brought back.`,
    uneven(r.unevenRows),
  ],
  duplicates: (r: DuplicatesReport): Warnings => [r.blankKeyRows > 0 && `${plural(r.blankKeyRows, "row")} with nothing in the compared columns ${r.blankKeyRows === 1 ? "was" : "were"} kept.`],
  shopify: (r: ShopifyReport): Warnings => [
    r.missingHandle && "Some products use several rows, but there’s no URL handle column to tie those rows together.",
    r.bothBarcodes && "The file has more than one barcode column, which Shopify rejects.",
    r.partialPackage && "The four Packed product columns go together, and some are missing.",
    r.tooLarge && "The file is over Shopify’s 15 MB limit.",
    r.missingOptions && "There’s a SKU or weight column but no Option1 name and value. When you update existing products this way, Shopify deletes their variants and makes a new one.",
  ],
  numbers: (r: NumbersReport): Warnings =>
    r.columns.map((c) => c.currencies.length > 1 && `“${columnName(r.facts.columns, c.index)}” has amounts in more than one currency: ${c.currencies.slice(0, 6).join(", ")}.`),
  mask: (r: MaskReport): Warnings => [
    r.unevenRows > 0 && `${plural(r.unevenRows, "row")} ${r.unevenRows === 1 ? "doesn’t" : "don’t"} line up with the headings and ${r.unevenRows === 1 ? "was" : "were"} left out.`,
  ],
  bank: (r: BankReport): Warnings => [
    !r.complete && "The file stops before its end, so transactions may be missing.",
    r.badAmounts > 0 && `${plural(r.badAmounts, "amount")} ${r.badAmounts === 1 ? "isn’t a number and was" : "aren’t numbers and were"} copied as text.`,
    r.badDates > 0 && `${plural(r.badDates, "date")} couldn’t be read and ${r.badDates === 1 ? "was" : "were"} copied as in the file.`,
    r.repeatedIds > 0 && `${plural(r.repeatedIds, "transaction")} ${r.repeatedIds === 1 ? "has" : "have"} the same ID as another one.`,
  ],
  json: (r: JsonReport): Warnings => [twice(r.repeatedKeys)],
  jsontable: (r: JsonTableReport): Warnings => [r.repeatedKeys > 0 && `${twice(r.repeatedKeys)} Only the last value of each is in the table.`],
  xml: (r: XmlReport): Warnings => [r.mixed !== null && `“${r.mixed}” mixes text with tags. Its own text is kept in one column, but not where the tags stood in it.`],
  base64: (r: Base64Report): Warnings => [
    r.cutShort && "The text stops partway through, so the end of the file is missing.",
    r.claims !== null && `The text says it holds ${r.claims}, but the content is ${withArticle(r.kind.name)}.`,
    r.kind.risky === true && "This kind of file can run code when you open it. Only open it if you trust where the text came from.",
  ],
  edi850: edi,
  edi855: edi,
  edi856: edi,
  edi997: edi,
  edi810: edi,
};

/** What the visitor would be warned about on screen, for files that are fixed without being opened. */
export function warningsFor(tool: ToolId, report: unknown): string[] {
  const { facts } = report as { facts: FileFacts | DocumentFacts };
  const guessed = facts.encodingGuessed && facts.encoding && `This file doesn’t say how its text is encoded. It was read as ${encodingNames[facts.encoding]}, so check accented letters in the result.`;
  const own = (found as unknown as Partial<Record<ToolId, (report: unknown) => Warnings>>)[tool]?.(report) ?? [];
  return [guessed || null, ...own].filter((w): w is string => Boolean(w));
}
