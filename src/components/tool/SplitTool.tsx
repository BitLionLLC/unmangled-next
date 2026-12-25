"use client";

import { useState } from "react";
import { limits } from "@/config/site";
import { formatBytes, formatCount, plural } from "@/lib/format";
import type { SplitOptions, SplitPreview, SplitReport } from "@/lib/tools/split";
import { Check, Choice, TableFrame, ToolLink, Visible } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const steps = [1_000_000, 500_000, 250_000, 100_000, 50_000, 25_000, 10_000, 5_000, 1_000, 500, 100, 50, 10, 1];

/** The largest round number that makes at least two files Excel can open. */
function suggestRows(rows: number) {
  return steps.find((step) => step < rows) ?? 1;
}

function sample() {
  const cities = ["Boston", "Zürich", "Osaka", "São Paulo", "Leeds"];
  const lines = ["order_id,sku,item,city,qty"];
  for (let i = 1; i <= 900; i++)
    lines.push(`${10_000 + i},${String(i * 37).padStart(6, "0")},"Desk lamp, size ${(i % 4) + 1}",${cities[i % 5]},${(i % 9) + 1}`);
  return new File([`${lines.join("\n")}\n`], "sample-orders.csv");
}

function Settings({ options, setOptions, report }: SettingsProps<SplitReport, SplitOptions, SplitPreview>) {
  const set = (change: Partial<SplitOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div>
        <Choice
          legend="Split by"
          value={options.by}
          onChange={(by) => set({ by: by as SplitOptions["by"] })}
          options={[
            { value: "rows", label: "Number of rows" },
            { value: "size", label: "File size", hint: "A row is never cut in half, so files can be slightly smaller." },
          ]}
        />
        {options.by === "rows" ? (
          <NumberField key="rows" label="Rows in each file" value={options.rowsPerFile} step={1} onChange={(rowsPerFile) => set({ rowsPerFile })} />
        ) : (
          <NumberField key="size" label="Largest file, in MB" value={options.mbPerFile} step="any" onChange={(mbPerFile) => set({ mbPerFile })} />
        )}
      </div>
      <div className="space-y-2">
        <Check checked={options.bom} onChange={(bom) => set({ bom })} hint="Adds an invisible marker (a UTF-8 byte order mark) at the start of each file.">
          Help Excel read accented letters
        </Check>
        {report.formulaRows > 0 && (
          <Check
            checked={!options.exact}
            onChange={(safe) => set({ exact: !safe })}
            hint="Adds an apostrophe to cells that a spreadsheet could run as a formula. Turn this off for an exact copy."
          >
            Make formulas safe in {plural(report.formulaRows, "row")}
          </Check>
        )}
      </div>
    </div>
  );
}

function NumberField({ label, value, step, onChange }: { label: string; value: number; step: number | "any"; onChange(value: number): void }) {
  const [text, setText] = useState(String(value));
  return (
    <label className="mt-3 block">
      <span className="mb-1 block font-semibold">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        className="field w-44 font-mono"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(Number(e.target.value));
        }}
      />
    </label>
  );
}

function Preview({ report, options, preview }: { report: SplitReport; options: SplitOptions; preview: SplitPreview }) {
  const { facts } = report;
  if (preview.problem) return <p className="text-was">{preview.problem}</p>;
  return (
    <div className="space-y-6">
      <p>
        Before: 1 file with {plural(facts.rows, "row")}, {formatBytes(facts.bytes)}.<br />
        After:{" "}
        <strong className="now" data-testid="after">
          {plural(preview.totalFiles, "file")}
        </strong>
        , each starting with the header row.
      </p>
      {preview.oversizeRows > 0 && (
        <p className="text-care">
          {plural(preview.oversizeRows, "row")} can’t fit under that size alone, so {preview.oversizeRows === 1 ? "its file" : "their files"} will be larger.
        </p>
      )}
      <TableFrame label="Files that will be created">
        <table className="grid-table">
          <thead>
            <tr><th>File</th><th>Rows from your file</th><th>Rows</th><th>Size</th></tr>
          </thead>
          <tbody>
            {preview.parts.map((part, i) => (
              <tr key={part.firstRow}>
                <td>{i + 1}</td>
                <td>{formatCount(part.firstRow)} to {formatCount(part.lastRow)}</td>
                <td>{formatCount(part.rows)}</td>
                <td className="whitespace-nowrap">{formatBytes(part.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {preview.totalFiles > preview.parts.length && (
        <p className="text-quiet">Showing the first {preview.parts.length} files.</p>
      )}
      <div>
        <h3 className="mb-2 text-lg">Top of the first file</h3>
        <TableFrame label="First rows of the first file">
          <table className="grid-table">
            <thead>
              <tr>{facts.columns.map((name, i) => <th key={i}><span className="now">{name}</span></th>)}</tr>
            </thead>
            <tbody>
              {report.sampleRows.map((row, i) => (
                <tr key={i}>{row.map((cell, j) => <td key={j}><Visible text={cell} /></td>)}</tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </div>
      {!options.exact && preview.formulaSamples.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg">Formulas made safe</h3>
          <ul className="space-y-1 font-mono text-[0.9375rem] break-all">
            {preview.formulaSamples.map((s) => (
              <li key={s.row}>Row {formatCount(s.row)}: <del className="was">{s.before}</del> <ins className="now no-underline">{s.after}</ins></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const ui: ToolUi<SplitReport, SplitOptions, SplitPreview> = {
  id: "split",
  sample,
  initialOptions: ({ facts }) => ({
    by: "rows",
    rowsPerFile: suggestRows(facts.rows),
    mbPerFile: Math.max(1, Math.min(100, Math.ceil(facts.bytes / 2_000_000))),
    exact: false,
    bom: facts.hasBom,
  }),
  headline: ({ facts }) =>
    facts.rows > limits.excelDataRows
      ? `${plural(facts.rows, "row")}. That’s ${formatCount(facts.rows - limits.excelDataRows)} more than Excel can show.`
      : `${plural(facts.rows, "row")}. This fits in Excel, and you can still split it for an import limit.`,
  findings: (r) => [
    ...(r.unclosedQuotes
      ? [{ tone: "problem" as const, text: <>A quotation mark is never closed on line {formatCount(r.firstUnclosedLine)}{r.unclosedQuotes > 1 && ` and ${plural(r.unclosedQuotes - 1, "other line")}`}. <ToolLink to="columns">Repair it first</ToolLink>, or other programs may misread the rows after it.</> }]
      : []),
    ...(r.unevenRows
      ? [{ tone: "care" as const, text: <>{formatCount(r.unevenRows)} of {plural(r.facts.rows, "row")} {r.unevenRows === 1 ? "has" : "have"} a different number of columns than the header. Splitting copies them as they are. <ToolLink to="columns">See the exact lines</ToolLink>.</> }]
      : [{ tone: "ok" as const, text: `Every row has ${plural(r.facts.columns.length, "column")}, so the file can be split cleanly.` }]),
    ...(r.formulaRows
      ? [{ tone: "care" as const, text: `${plural(r.formulaRows, "row")} ${r.formulaRows === 1 ? "has a cell" : "have cells"} that a spreadsheet could run as a formula.` }]
      : []),
  ],
  Settings,
  Preview,
  blocked: (_, preview) => preview.problem,
  outputRows: ({ facts }) => facts.rows,
  rowsNoun: "split rows",
  next: (r) =>
    r.unevenRows
      ? { to: "columns", text: "Some rows have the wrong number of columns. Check your original file for the exact lines.", pass: "original" }
      : { to: "zeros", text: "Opening these in Excel? Turn the first file into a workbook that keeps ZIP codes and long IDs intact.", pass: "result" },
};

export const SplitTool = () => <ToolShell ui={ui} />;
