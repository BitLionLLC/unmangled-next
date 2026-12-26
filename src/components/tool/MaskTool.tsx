"use client";

import { formatCount, plural } from "@/lib/format";
import { kindNames, type MaskAction, type MaskColumn, type MaskOptions, type MaskPreview, type MaskReport, suggestedAction } from "@/lib/tools/mask";
import type { Findable } from "@/lib/tools/personal";
import { columnName } from "@/lib/tools/shared";
import { FormulaCheck, TableFrame, ToolLink, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      [
        "order,name,email,phone,birth_date,city,total,notes",
        "1001,Ada Park,ada@example.com,555-010-0101,1988-04-12,Boston,19.90,Call 555-010-0101 after 5",
        "1002,Sam Lee,sam@example.com,555-010-0102,1990-11-02,Denver,45.00,",
        "1003,Ada Park,ada@example.com,555-010-0101,1988-04-12,Boston,4.50,Send the invoice to billing@example.org",
        "1004,Mia Cole,mia@example.com,555-010-0104,1975-07-30,Austin,60.00,Gift",
        "",
      ].join("\n"),
    ],
    "sample-orders.csv",
  );

const kinds = (inside: MaskColumn["inside"]) => (Object.entries(inside) as [Findable, number][]).map(([kind, rows]) => `${kindNames[kind]} (${plural(rows, "row")})`).join(", ");
const holds = ({ kind, inside }: MaskColumn) => (kind === "text" ? `Text with ${kinds(inside)}` : kind ? kindNames[kind].replace(/^\w/, (c) => c.toUpperCase()) : "Nothing recognized");

const actions: { value: MaskAction; label: string }[] = [
  { value: "keep", label: "Keep as it is" },
  { value: "code", label: "Replace with a code" },
  { value: "part", label: "Hide most of it" },
  { value: "text", label: "Hide details inside the text" },
  { value: "year", label: "Keep only the year" },
  { value: "blank", label: "Empty the cells" },
  { value: "remove", label: "Remove the column" },
];

function Settings({ report, options, preview, setOptions }: SettingsProps<MaskReport, MaskOptions, MaskPreview>) {
  const { columns } = report.facts;
  return (
    <div className="space-y-5">
      <p className="max-w-[68ch]">With a code, the same person stays the same person: every ada@example.com becomes the same stand-in, so you can still count and group rows.</p>
      <TableFrame label="What to do with each column" tall={false}>
        <table className="grid-table">
          <thead><tr><th>Column</th><th>Seems to hold</th><th>What to do</th></tr></thead>
          <tbody>
            {report.columns.map((c) => {
              const name = columnName(columns, c.index);
              return (
                <tr key={c.index}>
                  <th scope="row" className="align-middle!">{name}</th>
                  <td className="min-w-40 font-sans align-middle!"><span className={c.kind ? "text-care" : "text-quiet"}>{holds(c)}</span></td>
                  <td>
                    <select className="field" aria-label={`What to do with ${name}`} value={options.actions[c.index] ?? "keep"} onChange={(e) => setOptions({ ...options, actions: { ...options.actions, [c.index]: e.target.value as MaskAction } })}>
                      {actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
      {preview.exposed.length > 0 && (
        <p role="status" className="border-l-4 border-care bg-care-bg px-3 py-2 text-care">
          Still readable in the new file: {preview.exposed.map((i) => columnName(columns, i)).join(", ")}. A postal code, a city, and a birth date together can be enough to identify someone.
        </p>
      )}
      <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => setOptions({ ...options, exact })} />
    </div>
  );
}

function Preview({ report, preview }: { report: MaskReport; preview: MaskPreview }) {
  const { columns } = report.facts;
  return (
    <div className="space-y-3">
      <p>The first rows of the new file. Highlighted values were changed. Columns set to be removed are already gone.</p>
      <TableFrame label="Rows after hiding">
        <table className="grid-table" data-testid="after">
          <thead><tr><th>Line</th>{preview.columns.map((i) => <th key={i}>{columnName(columns, i)}</th>)}</tr></thead>
          <tbody>
            {preview.rows.map((row) => (
              <tr key={row.line}>
                <td>{formatCount(row.line)}</td>
                {row.cells.map((cell, i) => (
                  <td key={i}>{cell.before === cell.after ? <Visible text={cell.after} /> : cell.after ? <span className="now"><Visible text={cell.after} /></span> : <span className="font-sans text-quiet">emptied</span>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

export const maskUi: ToolUi<MaskReport, MaskOptions, MaskPreview> = {
  id: "mask",
  sample,
  initialOptions: (r, previous) => previous ?? { actions: Object.fromEntries(r.columns.flatMap((c) => (suggestedAction(c.kind) === "keep" ? [] : [[c.index, suggestedAction(c.kind)]]))), exact: false },
  headline: (r) => {
    const found = r.columns.filter((c) => c.kind).length;
    return found ? `${formatCount(found)} of ${plural(r.facts.columns.length, "column")} may hold personal data.` : "Nothing here looks like personal data to our checks.";
  },
  findings: (r) => {
    const names = (list: MaskColumn[]) => list.map((c) => columnName(r.facts.columns, c.index)).join(", ");
    const direct = r.columns.filter((c) => c.kind && c.kind !== "area" && c.kind !== "text");
    const text = r.columns.filter((c) => c.kind === "text");
    const area = r.columns.filter((c) => c.kind === "area");
    const findings: Finding[] = [];
    if (r.unevenRows)
      findings.push({
        tone: "problem",
        text: <>{plural(r.unevenRows, "row")} {r.unevenRows === 1 ? "doesn’t" : "don’t"} line up with the headings, the first on line {formatCount(r.firstUneven)}. A value in the wrong column wouldn’t be hidden, so {r.unevenRows === 1 ? "this row is" : "these rows are"} left out. <ToolLink to="columns">Repair the columns</ToolLink> first to keep {r.unevenRows === 1 ? "it" : "them"}.</>,
      });
    if (direct.length) findings.push({ tone: "problem", text: `These columns identify people directly: ${names(direct)}.` });
    for (const c of text) findings.push({ tone: "problem", text: `${columnName(r.facts.columns, c.index)} holds ${kinds(c.inside)} inside its text.` });
    if (area.length) findings.push({ tone: "care", text: `${names(area)} can help identify someone when combined with other details. ${area.length === 1 ? "It’s" : "They’re"} kept unless you change that.` });
    findings.push({ tone: "care", text: "Names inside text and unusual ID numbers can’t be recognized. Go through the columns below yourself." });
    return findings;
  },
  settingsTitle: "Choose what to hide",
  Settings,
  Preview,
  outputRows: (_, p) => p.rowsTotal,
  rowsNoun: "rows with details hidden",
  next: () => null,
};

export const MaskTool = () => <ToolShell ui={maskUi} />;
