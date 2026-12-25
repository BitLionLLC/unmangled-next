"use client";

import { formatCount, plural } from "@/lib/format";
import type { JsonTableOptions, JsonTablePreview, JsonTableReport, TableView } from "@/lib/tools/jsontable";
import { Choice, FormatChoice, Original, TableFrame } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      JSON.stringify(
        {
          exported: "2026-03-02",
          orders: [
            { id: "1001", customer: { name: "Ada Park", city: "Boston" }, tags: ["gift", "rush"], items: [{ sku: "00412", qty: 2, price: 19.9 }, { sku: "00087", qty: 1, price: 45 }] },
            { id: "1002", customer: { name: "Sam Lee", city: "Denver" }, tags: [], items: [{ sku: "10031", qty: 1, price: 60 }] },
            { id: "1003", customer: { name: "Mia Cole", city: "Reno", vip: true }, tags: ["gift"], items: [] },
          ],
        },
        null,
        2,
      ),
    ],
    "sample-orders.json",
  );

const readable = (path: string) => path.split("\u0000").join(".") || "the whole file";
const listsFor = (r: JsonTableReport, source: string) => r.lists[Math.max(0, r.sources.findIndex((s) => s.path === source))];

/** Lists of objects need rows of their own. Short lists of words read best in one cell. */
function suggest(r: JsonTableReport, source: string): Pick<JsonTableOptions, "source" | "lists" | "expand"> {
  const lists = listsFor(r, source);
  const objects = lists.filter((l) => l.objects);
  return { source, lists: !objects.length ? "cell" : objects.length === 1 ? "rows" : "sheets", expand: lists[0]?.path ?? "" };
}

function Settings({ report, options, setOptions }: SettingsProps<JsonTableReport, JsonTableOptions, JsonTablePreview>) {
  const lists = listsFor(report, options.source);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-6">
        {report.sources.length > 1 && (
          <label className="block">
            <span className="mb-1 block font-semibold">Where are the records?</span>
            <select className="field w-full" value={options.source} onChange={(e) => setOptions({ ...options, ...suggest(report, e.target.value) })}>
              {report.sources.map(({ path, records }) => (
                <option key={path} value={path}>{path ? `${readable(path)} (${plural(records, "record")})` : records === 1 ? "The whole file, as one record" : `The whole file (${plural(records, "record")})`}</option>
              ))}
            </select>
          </label>
        )}
        {lists.length > 0 && (
          <Choice
            legend="Lists inside a record"
            value={options.lists}
            onChange={(value) => setOptions({ ...options, lists: value as JsonTableOptions["lists"] })}
            options={[
              { value: "rows", label: "One row for each item", hint: "The record’s other values repeat on every row. Other lists stay in one cell." },
              { value: "sheets", label: "A separate table for each list", hint: "Row numbers link each item to its record." },
              { value: "cell", label: "Keep each list in one cell", hint: "Simple lists are joined with commas. Lists of objects stay as JSON." },
            ]}
          />
        )}
        {options.lists === "rows" && lists.length > 1 && (
          <label className="block">
            <span className="mb-1 block font-semibold">Which list gets the rows?</span>
            <select className="field w-full" value={options.expand} onChange={(e) => setOptions({ ...options, expand: e.target.value })}>
              {lists.map(({ path, items }) => (
                <option key={path} value={path}>{readable(path)} ({plural(items, "item")})</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <FormatChoice options={options} onChange={setOptions} many={options.lists === "sheets"} />
    </div>
  );
}

export function PreviewTable({ table, testId }: { table: TableView; testId?: string }) {
  return (
    <TableFrame label={`Preview of ${table.name}`}>
      <table className="grid-table" data-testid={testId}>
        <thead>
          <tr>{table.columns.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className="max-w-96 min-w-16 break-words whitespace-pre-wrap">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

function Preview({ preview, options }: { options: JsonTableOptions; preview: JsonTablePreview }) {
  return (
    <>
      <Original label="Before: the first record" text={preview.before} open />
      <div className="space-y-5" data-testid="after">
        {preview.tables.map((table, i) => (
          <div key={table.name + i}>
            <h3 className="mb-2 text-lg">
              {options.lists === "sheets" ? table.name : "After"} <span className="font-normal text-quiet">({plural(table.total, "row")})</span>
            </h3>
            <PreviewTable table={table} />
          </div>
        ))}
      </div>
      <p className="mt-2 text-quiet">Shows up to 25 rows and 60 columns of each table.</p>
    </>
  );
}

const ui: ToolUi<JsonTableReport, JsonTableOptions, JsonTablePreview> = {
  id: "jsontable",
  sample,
  reads: { name: "JSON", accept: ".json,.jsonl,.ndjson,.txt,application/json,text/plain", paste: "Paste your JSON", pastedAs: "pasted.json" },
  initialOptions: (r, previous) => previous ?? { ...suggest(r, r.sources[0].path), format: "xlsx", exact: false },
  headline: (r) => `Found ${plural(r.sources[0].records, "record")} in ${r.sources[0].path ? `“${readable(r.sources[0].path)}”` : "this file"}.`,
  findings: (r) => {
    const lists = r.lists[0];
    return [
      lists.length
        ? { tone: "care", text: `Each record can hold ${plural(lists.length, "list")}: ${lists.slice(0, 5).map((l) => `${readable(l.path)} (${formatCount(l.items)})`).join(", ")}${lists.length > 5 ? ", and more" : ""}. A table has no place for a list inside a row, so choose what to do with ${lists.length === 1 ? "it" : "them"} below.` }
        : { tone: "ok", text: "The records hold no lists, so each one fits on a row." },
      ...(r.sources[0].path ? [{ tone: "care" as const, text: `Only “${readable(r.sources[0].path)}” becomes a table. Anything outside it is left out, unless you choose the whole file below.` }] : []),
      ...(r.repeatedKeys ? [{ tone: "care" as const, text: `${plural(r.repeatedKeys, "name")} ${r.repeatedKeys === 1 ? "appears" : "appear"} twice in the same object. Only the last value of each can be shown.` }] : []),
    ];
  },
  settingsTitle: "Choose the layout",
  Settings,
  Preview,
  blocked: (_, p) => p.blocked,
  outputRows: (_, p) => p.rows,
  rowsNoun: "rows",
  next: () => ({
    to: "duplicates",
    text: "Exports often repeat records. Check these rows for duplicates.",
    pass: "result",
    as: (options) => ({ ...options, format: "csv" }),
  }),
};

export const JsonTableTool = () => <ToolShell ui={ui} />;
