"use client";

import { formatCount, plural } from "@/lib/format";
import type { Problem } from "@/lib/json/loose";
import type { JsonOptions, JsonPreview, JsonReport } from "@/lib/tools/json";
import { Choice, TableFrame, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      `{
  // Exported from the old store
  'store': "Harbor Goods",
  "products": [
    { sku: "00412", "name": "Desk lamp", "price": 19.90, },
    { "sku": "00087", "name": "Shelf, 24" oak", "price": 45.00 }
    { "sku": "10031", "name": "Mirror", "price": NaN, "zip": 02134 }
  ],
  "active": True
}
`,
    ],
    "sample-products.json",
  );

/** What each problem is called, and what the repair does. `check` marks a best guess. */
const words: Record<Problem, { one: string; fix: string; check?: true }> = {
  comment: { one: "a comment", fix: "Removed. JSON has no comments." },
  trailingComma: { one: "a comma after the last item", fix: "Removed the comma." },
  extraComma: { one: "a stray comma or semicolon", fix: "Removed it, or made it a comma." },
  missingComma: { one: "a missing comma", fix: "Added the comma." },
  quotes: { one: "the wrong kind of quotation marks", fix: "Changed to straight double quotes." },
  unquotedKey: { one: "a name without quotes", fix: "Added double quotes." },
  unquotedText: { one: "text without quotes", fix: "Added double quotes.", check: true },
  innerQuote: { one: "a quotation mark inside text", fix: "Added a backslash before it." },
  lineBreak: { one: "a line break or tab inside text", fix: "Written as \\n or \\t." },
  escape: { one: "a backslash that means nothing in JSON", fix: "Doubled the backslash, or removed it before a single quote." },
  python: { one: "a word spelled as in Python", fix: "Changed to true, false, or null." },
  notANumber: { one: "a value JSON doesn’t have, such as NaN", fix: "Changed as you chose above.", check: true },
  leadingZero: { one: "a number that starts with 0", fix: "Changed as you chose above.", check: true },
  numberStyle: { one: "a number written in a way JSON doesn’t allow", fix: "Same number, written the JSON way." },
  unclosedText: { one: "text with no closing quote", fix: "Added a quote where the text seems to end.", check: true },
  missingColon: { one: "a missing colon", fix: "Added the colon." },
  missingValue: { one: "a name with no value", fix: "Filled in null.", check: true },
  wrongBracket: { one: "a bracket that doesn’t match", fix: "Closed with the bracket that fits.", check: true },
  extraBracket: { one: "an extra bracket at the end", fix: "Removed the bracket.", check: true },
  endsEarly: { one: "an ending that is missing", fix: "Added the closing bracket.", check: true },
  wrapper: { one: "code around the data", fix: "Removed the code and kept the value." },
  lines: { one: "several values with nothing joining them", fix: "Put them all in one list." },
  space: { one: "an invisible character between values", fix: "Changed to a normal space." },
};

const count = (r: JsonReport) => Object.values(r.problems).reduce((sum, n) => sum + n, 0);

/** One box for each kind of attention needed, not one for each kind of mistake. */
function found(r: JsonReport, check: boolean, tone: Finding["tone"], lead: string): Finding[] {
  const list = (Object.entries(r.problems) as [Problem, number][]).filter(([problem]) => problem !== "lines" && Boolean(words[problem].check) === check);
  if (!list.length) return [];
  return [{ tone, text: `${lead} ${list.map(([problem, n]) => words[problem].one + (n > 1 ? ` (${formatCount(n)} times)` : "")).join("; ")}.` }];
}

function Settings({ report, options, setOptions }: SettingsProps<JsonReport, JsonOptions, JsonPreview>) {
  const set = (change: Partial<JsonOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Choice
        legend="Spacing"
        value={options.layout}
        onChange={(layout) => set({ layout: layout as JsonOptions["layout"] })}
        options={[
          { value: "keep", label: "Keep it as it is", hint: "Only the listed changes are made." },
          { value: "pretty", label: "One value on each line, indented" },
          { value: "compact", label: "No extra spaces, for the smallest file" },
        ]}
      />
      <div className="space-y-6">
        {report.problems.notANumber && (
          <Choice
            legend="NaN, Infinity, and undefined"
            value={options.words}
            onChange={(value) => set({ words: value as JsonOptions["words"] })}
            options={[{ value: "null", label: "Change to null, meaning no value" }, { value: "text", label: "Keep the word, as text" }]}
          />
        )}
        {report.problems.leadingZero && (
          <Choice
            legend="Numbers that start with 0, such as 02134"
            value={options.zeros}
            onChange={(value) => set({ zeros: value as JsonOptions["zeros"] })}
            options={[{ value: "text", label: "Keep every digit, as text" }, { value: "number", label: "Drop the zeros and keep a number" }]}
          />
        )}
      </div>
    </div>
  );
}

function Preview({ options, preview, setOptions, report }: { report: JsonReport; options: JsonOptions; preview: JsonPreview; setOptions(options: JsonOptions): void }) {
  if (!preview.total)
    return (
      <>
        <p className="mb-3">Nothing needs to change. This is the start of the file:</p>
        <pre tabIndex={0} aria-label="Start of the file" className="max-h-72 overflow-auto rounded-md border border-rule bg-page p-3 font-mono text-[0.9375rem]">{preview.start}</pre>
      </>
    );
  return (
    <>
      <p className="mb-3">
        {report.stuck ? "These changes were found before the repair had to stop:" : `Every change, in file order. ${options.layout === "keep" ? "Nothing else is touched." : "Spacing is rewritten too, as you chose."}`}
      </p>
      <TableFrame label="Changes to the JSON">
        <table className="grid-table" data-testid="changes">
          <thead>
            <tr><th scope="col">Line</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">What changed</th></tr>
          </thead>
          <tbody>
            {preview.changes.map((change, i) => (
              <tr key={i}>
                <td>{formatCount(change.line)}</td>
                <td className="min-w-56 break-words whitespace-pre-wrap">
                  {change.lead}
                  {change.was ? <del className="was"><Visible text={change.was} /></del> : <span className="was" title="Something is missing here">‸</span>}
                  {change.tail}
                </td>
                <td className="min-w-56 break-words whitespace-pre-wrap">
                  {change.lead}
                  {change.now && <ins className="now no-underline"><Visible text={change.now} /></ins>}
                  {change.tail}
                </td>
                <td className="min-w-48 font-sans">
                  {words[change.problem].check && <strong className="text-care">Check: </strong>}
                  {words[change.problem].fix}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {preview.changes.length < preview.total && (
        <p className="mt-3 flex flex-wrap items-center gap-x-4">
          Showing {formatCount(preview.changes.length)} of {plural(preview.total, "change")}.
          <button type="button" className="btn-link" onClick={() => setOptions({ ...options, show: options.show + 400 })}>
            Show more
          </button>
        </p>
      )}
    </>
  );
}

const ui: ToolUi<JsonReport, JsonOptions, JsonPreview> = {
  id: "json",
  sample,
  reads: { name: "JSON", accept: ".json,.jsonl,.ndjson,.txt,.js,application/json,text/plain", paste: "Paste your JSON", pastedAs: "pasted.json" },
  initialOptions: (_, previous) => previous ?? { layout: "keep", words: "null", zeros: "text", show: 100 },
  headline: (r) =>
    r.valid
      ? "This JSON is valid."
      : r.first
        ? r.first.problem === "lines"
          ? `This file holds ${formatCount(r.separate)} separate JSON values, not one.`
          : `Line ${formatCount(r.first.line)} breaks this JSON: ${words[r.first.problem].one}.`
        : `This JSON breaks on line ${formatCount(r.stuck!.line)}.`,
  findings: (r) => [
    ...(r.stuck
      ? [{ tone: "problem" as const, text: `Line ${formatCount(r.stuck.line)}, column ${formatCount(r.stuck.column)} can’t be repaired without guessing too much. Fix that spot in a text editor, then check the file again.` }]
      : []),
    ...(r.first && !r.stuck ? [{ tone: "ok" as const, text: `${count(r) === 1 ? "The problem" : `All ${plural(count(r), "problem")}`} can be repaired. The first is at line ${formatCount(r.first.line)}, column ${formatCount(r.first.column)}.` }] : []),
    ...found(r, false, "problem", "Found"),
    ...found(r, true, "care", "These could be fixed in more than one way, so look at the result:"),
    ...(r.separate ? [{ tone: "care" as const, text: "One value on each line is a real format, called JSON Lines, and some programs expect it. The repair joins the values into one list." }] : []),
    ...(r.repeatedKeys ? [{ tone: "care" as const, text: `${plural(r.repeatedKeys, "name")} ${r.repeatedKeys === 1 ? "appears" : "appear"} twice in the same object. That’s allowed, but most programs only use the last one. Nothing was removed.` }] : []),
  ],
  Settings,
  Preview,
  blocked: (r) => (r.stuck ? "There’s nothing to download until that line is fixed by hand." : null),
  outputRows: () => 0,
  rowsNoun: "",
  downloadLabel: (r) => (r.valid ? "Download the JSON" : "Download the repaired JSON"),
  next: () => ({ to: "jsontable", text: "Need this data in a spreadsheet? Turn the repaired JSON into a table.", pass: "result" }),
};

export const JsonTool = () => <ToolShell ui={ui} />;
