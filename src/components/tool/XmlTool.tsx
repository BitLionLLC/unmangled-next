"use client";

import { formatCount, plural } from "@/lib/format";
import type { XmlOptions, XmlPreview, XmlReport } from "@/lib/tools/xml";
import { Check, Choice, FormatChoice, Original, TableFrame } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      `<?xml version="1.0" encoding="UTF-8"?>
<catalog updated="2026-03-02">
  <supplier>Harbor Goods</supplier>
  <product sku="00412">
    <name>Desk lamp</name>
    <price currency="USD">19.90</price>
    <colors><color>Black</color><color>Brass</color></colors>
    <stock>14</stock>
  </product>
  <product sku="00087">
    <name>Shelf &amp; bracket</name>
    <price currency="USD">45.00</price>
    <stock>3</stock>
  </product>
  <product sku="10031">
    <name>Mirror</name>
    <price currency="EUR">60.00</price>
    <colors><color>Oak</color></colors>
    <stock>0</stock>
  </product>
</catalog>
`,
    ],
    "sample-catalog.xml",
  );

const fieldsOf = (r: XmlReport, record: number) => r.fields[Math.max(0, r.records.findIndex((x) => x.id === record))];
const inside = (r: XmlReport, record: number) => fieldsOf(r, record).filter((f) => !f.outside).map((f) => f.key);

function Settings({ report, options, setOptions }: SettingsProps<XmlReport, XmlOptions, XmlPreview>) {
  const fields = fieldsOf(report, options.record);
  const picked = new Set(options.fields);
  const list = (outside: boolean) => {
    const shown = fields.filter((f) => f.outside === outside);
    if (!shown.length) return null;
    return (
      <fieldset className="min-w-0">
        <legend className="mb-1 font-semibold">{outside ? "Add values from around the record" : "Fields to include"}</legend>
        {outside && <p className="mb-1 text-quiet">These are the same for several rows, so they repeat.</p>}
        <div className="max-h-72 overflow-y-auto">
          {shown.map((field) => (
            <Check
              key={field.key}
              checked={picked.has(field.key)}
              onChange={(on) => setOptions({ ...options, fields: fields.map((f) => f.key).filter((key) => (key === field.key ? on : picked.has(key))) })}
            >
              <span className="break-all">{field.label}</span>{" "}
              <span className="break-all text-quiet">{field.sample && `such as ${field.sample}`}{field.repeats && " (can repeat)"}</span>
            </Check>
          ))}
        </div>
        {!outside && shown.length > 4 && (
          <p className="flex gap-4">
            <button type="button" className="btn-link" onClick={() => setOptions({ ...options, fields: [...options.fields.filter((key) => !shown.some((f) => f.key === key)), ...shown.map((f) => f.key)] })}>Check all</button>
            <button type="button" className="btn-link" onClick={() => setOptions({ ...options, fields: options.fields.filter((key) => !shown.some((f) => f.key === key)) })}>Clear all</button>
          </p>
        )}
      </fieldset>
    );
  };
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="min-w-0 space-y-6">
        <label className="block">
          <span className="mb-1 block font-semibold">What is one row?</span>
          <select
            className="field w-full"
            value={options.record}
            onChange={(e) => {
              const record = Number(e.target.value);
              setOptions({ ...options, record, fields: inside(report, record) });
            }}
          >
            {report.records.map(({ id, path, count }) => (
              <option key={id} value={id}>{path} ({formatCount(count)})</option>
            ))}
          </select>
        </label>
        {list(false)}
      </div>
      <div className="min-w-0 space-y-6">
        {list(true)}
        {fields.some((f) => f.repeats && picked.has(f.key)) && (
          <Choice
            legend="Fields that repeat inside a record"
            value={options.join}
            onChange={(join) => setOptions({ ...options, join })}
            options={[{ value: "; ", label: "Join with semicolons" }, { value: ", ", label: "Join with commas" }, { value: "\n", label: "Put each on its own line in the cell" }]}
          />
        )}
        <FormatChoice options={options} onChange={setOptions} />
      </div>
    </div>
  );
}

function Preview({ preview }: { preview: XmlPreview }) {
  return (
    <>
      <Original label="Before: the start of the first record" text={preview.before} open />
      {preview.others.length > 0 && (
        <p className="mb-4 border-l-4 border-care bg-care-bg px-3 py-2 text-care">
          <strong>Not in this table:</strong> {preview.others.map((o) => `${o.path} (${formatCount(o.count)})`).join(", ")}. To export {preview.others.length === 1 ? "it" : "one of these"}, choose it as the row above.
        </p>
      )}
      <h3 className="mb-2 text-lg">After</h3>
      {preview.rows.length ? (
        <TableFrame label="Preview of the table">
          <table className="grid-table" data-testid="after">
            <thead><tr>{preview.columns.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr></thead>
            <tbody>
              {preview.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} className="max-w-96 min-w-16 break-words whitespace-pre-wrap">{cell.joined ? <span className="now" title="Several values joined">{cell.text}</span> : cell.text}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      ) : (
        <p>These records start further into the file than the preview reads. The download still includes all {formatCount(preview.rowsTotal)}.</p>
      )}
      <p className="mt-2 text-quiet">Shows up to 25 rows from the start of the file. Highlighted cells hold several values joined together.</p>
    </>
  );
}

const ui: ToolUi<XmlReport, XmlOptions, XmlPreview> = {
  id: "xml",
  sample,
  reads: { name: "XML", article: "an", accept: ".xml,.rss,.atom,.xsd,.txt,application/xml,text/xml,text/plain", paste: "Paste your XML", pastedAs: "pasted.xml" },
  initialOptions: (r, previous) => previous ?? { record: r.records[0].id, fields: inside(r, r.records[0].id), join: "; ", format: "xlsx", exact: false },
  headline: (r) => (r.records[0].count > 1 ? `Found ${formatCount(r.records[0].count)} “${r.records[0].path.split("/").at(-1)}” records.` : "Nothing in this XML repeats, so it makes one row."),
  findings: (r) => [
    { tone: "ok", text: `Each one can hold up to ${plural(r.fields[0].filter((f) => !f.outside).length, "field")}. Uncheck any you don’t need.` },
    ...(r.fields[0].some((f) => f.repeats)
      ? [{ tone: "care" as const, text: `${r.fields[0].filter((f) => f.repeats).slice(0, 5).map((f) => f.label).join(", ")} can appear more than once in a record. Those values are joined in one cell. To get a row for each instead, choose the inner element as the row.` }]
      : []),
    ...(r.records.length > 2 ? [{ tone: "care" as const, text: "More than one part of this file repeats. Check that the right one is chosen as the row." }] : []),
    ...(r.mixed ? [{ tone: "care" as const, text: `“${r.mixed}” mixes text with tags. Its own text is kept in one column, but not where the tags stood in it.` }] : []),
  ],
  settingsTitle: "Choose the rows and columns",
  Settings,
  Preview,
  blocked: (_, p) => p.blocked,
  outputRows: (_, p) => p.rowsTotal,
  rowsNoun: "rows",
  next: () => ({
    to: "compare",
    text: "Get this feed regularly? Compare this table with another version to see what changed.",
    pass: "result",
    as: (options) => ({ ...options, format: "csv" }),
  }),
};

export const XmlTool = () => <ToolShell ui={ui} />;
