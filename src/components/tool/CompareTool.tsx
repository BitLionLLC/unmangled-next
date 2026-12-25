"use client";

import { formatCount, plural } from "@/lib/format";
import type { CompareOptions, ComparePreview, CompareReport } from "@/lib/tools/compare";
import { columnName } from "@/lib/tools/shared";
import { Check, ColumnChecks, FormulaCheck, TableFrame, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () => [
  new File(["sku,name,price,stock\n00412,Desk lamp,19.90,40\n00087,Oak shelf,45.00,12\n10020,Wall hook,4.50,300\n10031,Mirror,60.00,5\n"], "sample-stock-old.csv", { lastModified: 1 }),
  new File(["sku,name,stock,price\n10020,Wall hook,280,4.50\n00412,Desk lamp,40,21.90\n00087,Oak shelf,12,45.00\n10044,Coat rack,15,38.00\n"], "sample-stock-new.csv", { lastModified: 2 }),
];

const keyNames = (r: CompareReport) => r.shared.filter((c) => r.keys.includes(c.old)).map((c) => c.name).join(" and ");
const outputRows = (r: CompareReport) => r.changedCells + r.added + r.removed + r.notCompared;

function Settings({ report, options, read, setOptions, reread }: SettingsProps<CompareReport, CompareOptions, ComparePreview>) {
  const keys = read.columns ?? report.keys;
  const skip = read.skip ?? [];
  const shared = report.shared.map((c) => ({ index: c.old, name: c.name }));
  const others = shared.filter((c) => !keys.includes(c.index));
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <ColumnChecks
        legend="Match rows by"
        hint="Choose what identifies a row, such as an ID or SKU. Pick more than one if it takes several."
        columns={shared}
        value={keys}
        onChange={(columns) => reread({ columns })}
      />
      {others.length > 0 && (
        <ColumnChecks
          legend="Look for changes in"
          hint="Leave out columns that always differ, such as an export time."
          columns={others}
          value={others.map((c) => c.index).filter((i) => !skip.includes(i))}
          required={false}
          onChange={(on) => reread({ skip: others.map((c) => c.index).filter((i) => !on.includes(i)) })}
        />
      )}
      <div>
        <Check checked={read.trim ?? false} onChange={(trim) => reread({ trim })}>Ignore spaces before and after values</Check>
        <Check checked={read.ignoreCase ?? false} onChange={(ignoreCase) => reread({ ignoreCase })}>Ignore capital letters</Check>
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => setOptions({ exact })} />
      </div>
    </div>
  );
}

function Rows({ title, rows, columns, total, tone }: { title: string; rows: { line: number; cells: string[] }[]; columns: string[]; total: number; tone: "was" | "now" }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3 className="mb-2 text-lg">{title}</h3>
      <TableFrame label={title}>
        <table className="grid-table">
          <thead><tr><th>Line</th>{columns.map((_, i) => <th key={i}>{columnName(columns, i)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.line}>
                <td>{formatCount(row.line)}</td>
                {row.cells.map((cell, i) => <td key={i}>{cell && <span className={tone}><Visible text={cell} /></span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {total > rows.length && <p className="mt-1 text-quiet">Showing the first {rows.length} of {formatCount(total)}.</p>}
    </div>
  );
}

function Preview({ report, preview }: { report: CompareReport; preview: ComparePreview }) {
  const [old, fresh] = report.each;
  if (!report.changed && !report.added && !report.removed) return <p>No differences in the rows that could be matched.</p>;
  const empty = <span className="font-sans text-quiet">empty</span>;
  return (
    <div className="space-y-6">
      {preview.changed.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg">Changed values</h3>
          <TableFrame label="Changed values">
            <table className="grid-table">
              <thead><tr><th>{keyNames(report)}</th><th>Column</th><th>Old value</th><th>New value</th><th>Lines</th></tr></thead>
              <tbody>
                {preview.changed.flatMap((row) =>
                  row.cells.map((cell, i) => (
                    <tr key={`${row.newLine}-${i}`}>
                      <td>{row.key}</td>
                      <td>{cell.name}</td>
                      <td>{cell.before ? <del className="was"><Visible text={cell.before} /></del> : empty}</td>
                      <td>{cell.after ? <ins className="now no-underline"><Visible text={cell.after} /></ins> : empty}</td>
                      <td>{formatCount(row.oldLine)} → {formatCount(row.newLine)}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </TableFrame>
          {report.changed > preview.changed.length && <p className="mt-1 text-quiet">Showing the first {preview.changed.length} of {plural(report.changed, "changed row")}.</p>}
        </div>
      )}
      <Rows title="Added rows" rows={preview.added} columns={fresh.columns} total={report.added} tone="now" />
      <Rows title="Removed rows" rows={preview.removed} columns={old.columns} total={report.removed} tone="was" />
    </div>
  );
}

const ui: ToolUi<CompareReport, CompareOptions, ComparePreview> = {
  id: "compare",
  sample,
  several: { least: 2, most: 2, roles: ["Old file", "New file"] },
  initialOptions: (_, previous) => previous ?? { exact: false },
  headline: (r) =>
    r.added || r.removed || r.changed
      ? `${formatCount(r.added)} added, ${formatCount(r.removed)} removed, and ${formatCount(r.changed)} changed.`
      : r.notCompared
        ? "No differences in the rows that could be matched."
        : `All ${plural(r.same, "row")} are the same in both files.`,
  findings: (r) => {
    const findings: Finding[] = [{ tone: "ok", text: `Rows are matched by ${keyNames(r)}. ${plural(r.same, "row")} didn’t change. Row and column order don’t matter.` }];
    if (r.byColumn.length)
      findings.push({ tone: "care", text: `Values changed in ${r.byColumn.slice(0, 8).map((c) => `${c.name} (${plural(c.rows, "row")})`).join(", ")}${r.byColumn.length > 8 ? ` and ${r.byColumn.length - 8} more columns` : ""}.` });
    if (r.notCompared)
      findings.push({
        tone: "problem",
        text: `${plural(r.notCompared, "row")} couldn’t be matched, because ${keyNames(r)} is ${r.blankKeys === r.notCompared ? "blank" : r.blankKeys ? "blank or appears more than once" : "in more than one row"}. They’re listed in a separate file. Matching by another column may help.`,
      });
    if (r.onlyOld.length) findings.push({ tone: "care", text: `Only in the old file, so not compared: ${r.onlyOld.join(", ")}.` });
    if (r.onlyNew.length) findings.push({ tone: "care", text: `Only in the new file, so not compared: ${r.onlyNew.join(", ")}.` });
    return findings;
  },
  settingsTitle: "Adjust the comparison",
  Settings,
  Preview,
  blocked: (r) => (outputRows(r) ? null : "There are no differences to download."),
  outputRows,
  rowsNoun: "lines of differences",
  next: (r) =>
    r.notCompared > r.blankKeys
      ? { to: "duplicates", text: "Some keys appear more than once. Look for duplicate rows in the old file.", pass: "original" }
      : { to: "zeros", text: "Opening the list in Excel? Make a workbook that keeps SKUs and long IDs intact.", pass: "result" },
};

export const CompareTool = () => <ToolShell ui={ui} />;
