"use client";

import { formatCount, plural } from "@/lib/format";
import type { ColumnReport, Risk, ZerosOptions, ZerosPreview, ZerosReport } from "@/lib/tools/zeros";
import { Check, TableFrame, ToolLink, Visible } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const riskText: Record<Exclude<Risk, "lost">, (n: number) => string> = {
  zeros: (n) => `${plural(n, "leading zero", "values with leading zeros")}`,
  long: (n) => `${plural(n, "number")} over 15 digits`,
  exponent: (n) => `${plural(n, "value")} like 1E5`,
  date: (n) => `${plural(n, "value")} Excel reads as a date`,
};

const risksIn = (column: ColumnReport) =>
  (Object.keys(riskText) as (keyof typeof riskText)[]).filter((risk) => column.risks[risk] > 0);

const sample = () =>
  new File(
    [
      'order_id,customer,zip,sku,upc,size,price\n10000000000000000017,Ada Park,02134,00412,036000291452,3-4,19.90\n10000000000000000025,Ivo Brandt,00501,00087,041220576463,5-6,4.50\n10000000000000000033,"Noor Aziz",94110,1E5,036000291469,MAR1,12\n10000000000000000041,Tom Wu,07030,10020,012345678905,7-8,8.25\n',
    ],
    "sample-shipping.csv",
  );

function Settings({ report, options, setOptions }: SettingsProps<ZerosReport, ZerosOptions, ZerosPreview>) {
  const chosen = new Set(options.textColumns);
  const toggle = (i: number, on: boolean) =>
    setOptions({ textColumns: on ? [...options.textColumns, i].sort((a, b) => a - b) : options.textColumns.filter((c) => c !== i) });
  return (
    <fieldset>
      <legend className="font-semibold">Columns to store as text</legend>
      <p className="mb-3 max-w-[68ch] text-quiet">
        Columns Excel would change are already checked. In the others, plain numbers stay as numbers so you can add them
        up. Anything a number can’t hold exactly is kept as text either way.
      </p>
      <div className="mb-2 flex gap-5">
        <button type="button" className="btn-link" onClick={() => setOptions({ textColumns: report.columns.map((_, i) => i) })}>Choose all</button>
        <button type="button" className="btn-link" onClick={() => setOptions({ textColumns: [] })}>Choose none</button>
      </div>
      <div className="grid max-h-80 gap-x-6 gap-y-1 overflow-y-auto sm:grid-cols-2">
        {report.columns.map((column, i) => (
          <Check key={i} checked={chosen.has(i)} onChange={(on) => toggle(i, on)} hint={risksIn(column).map((r) => riskText[r](column.risks[r])).join(", ") || undefined}>
            <span className="font-mono break-all">{column.name || `Column ${i + 1}`}</span>
          </Check>
        ))}
      </div>
    </fieldset>
  );
}

function Preview({ report, preview }: { report: ZerosReport; preview: ZerosPreview }) {
  return (
    <>
      <p className="mb-3">
        <del className="was">Struck out</del> is what Excel keeps if you open the CSV directly.{" "}
        <ins className="now no-underline">Highlighted</ins> is what your new workbook shows.
      </p>
      <TableFrame label="Values before and after">
        <table className="grid-table">
          <thead>
            <tr>
              <th>Row</th>
              {report.columns.map((c, i) => <th key={i}>{c.name || `Column ${i + 1}`}</th>)}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map(({ row, cells }) => (
              <tr key={row}>
                <td className="text-quiet">{formatCount(row)}</td>
                {cells.map((cell, i) => (
                  <td key={i} className={cell.storedAs === "number" ? "text-right!" : ""}>
                    {cell.excel !== null ? (
                      <>
                        <del className="was">{cell.excel}</del>
                        <br />
                        <ins className="now no-underline"><Visible text={cell.value} /></ins>
                      </>
                    ) : (
                      <Visible text={cell.value} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      <p className="mt-2 text-quiet">Shows up to 50 rows with a problem, plus a few others to compare. Numbers are on the right, text on the left.</p>
    </>
  );
}

const ui: ToolUi<ZerosReport, ZerosOptions, ZerosPreview> = {
  id: "zeros",
  sample,
  initialOptions: (report) => ({
    textColumns: report.columns.flatMap((c, i) => (risksIn(c).length ? [i] : [])),
  }),
  headline: (r) =>
    r.riskyRows
      ? `Excel would change values in ${formatCount(r.riskyRows)} of ${plural(r.facts.rows, "row")}.`
      : r.lostRows
        ? "This file was already changed by Excel."
        : `Excel would open all ${plural(r.facts.rows, "row")} without changing a value.`,
  findings: (r) => [
    ...(r.lostRows
      ? [{ tone: "problem" as const, text: `${plural(r.lostRows, "row")} ${r.lostRows === 1 ? "holds a value" : "hold values"} like 1.23457E+14. The missing digits aren’t in this file, so no tool can bring them back. Go back to the program that made the CSV and export it again.` }]
      : []),
    ...(r.riskyRows
      ? [{ tone: "ok" as const, text: "The original digits are still in this file, so they can be kept." }]
      : r.lostRows
        ? []
        : [{ tone: "ok" as const, text: "No leading zeros, long numbers, or date lookalikes found. If zeros should be here, this copy was probably saved from Excel. Export the CSV again from where it came from." }]),
    ...(r.controlCells
      ? [{ tone: "care" as const, text: `${plural(r.controlCells, "cell")} ${r.controlCells === 1 ? "contains" : "contain"} invisible control characters. Excel files can’t store these, so they’ll be removed.` }]
      : []),
    ...(r.unevenRows
      ? [{ tone: "care" as const, text: <>{plural(r.unevenRows, "row")} {r.unevenRows === 1 ? "has" : "have"} a different number of columns than the header, so values may land under the wrong heading. <ToolLink to="columns">Fix those rows first</ToolLink>.</> }]
      : []),
    ...(r.formulaRows
      ? [{ tone: "ok" as const, text: `${plural(r.formulaRows, "row")} ${r.formulaRows === 1 ? "has a cell" : "have cells"} that look like formulas. They’re stored as plain text, so Excel won’t run them.` }]
      : []),
  ],
  Settings,
  Preview,
  blocked: (r) => r.blocked,
  outputRows: ({ facts }) => facts.rows,
  rowsNoun: "rows as an Excel file",
  next: (r) =>
    r.unevenRows
      ? { to: "columns", text: "Some rows have the wrong number of columns. Check the same CSV for the exact lines.", pass: "original" }
      : { to: "split", text: "Need smaller pieces for an import? Split the same CSV, with the header in every file.", pass: "original" },
};

export const ZerosTool = () => <ToolShell ui={ui} />;
