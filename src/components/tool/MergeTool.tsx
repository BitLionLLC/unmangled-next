"use client";

import { limits } from "@/config/site";
import { formatCount, plural } from "@/lib/format";
import type { MergeColumn, MergeOptions, MergePreview, MergeReport } from "@/lib/tools/merge";
import { columnName } from "@/lib/tools/shared";
import { Check, FormulaCheck, TableFrame, ToolLink, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () => [
  new File(["id,name,email,city\n1,Ada Park,ada@example.com,Boston\n2,Sam Lee,sam@example.com,Denver\n3,Mia Cole,mia@example.com,Austin\n"], "sample-january.csv"),
  new File(["E-mail,Name,ID,Phone\nivo@example.com,Ivo Brandt,4,555-0104\nnoor@example.com,Noor Aziz,5,555-0105\n"], "sample-february.csv"),
];

const totalRows = (r: MergeReport) => r.each.reduce((sum, f) => sum + f.rows, 0);

/** Moves a file's column into one column of the result. Columns left with no source disappear. */
function assign(columns: MergeColumn[], at: number, file: number, column: number | null): MergeColumn[] {
  return columns
    .map((c, i) => {
      const from = [...c.from];
      if (i === at) from[file] = column;
      else if (column !== null && from[file] === column) from[file] = null;
      return { ...c, from };
    })
    .filter((c) => c.from.some((f) => f !== null));
}

function Settings({ report, options, preview, names, setOptions }: SettingsProps<MergeReport, MergeOptions, MergePreview>) {
  const { columns } = options;
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-1 font-semibold">How the columns line up</h3>
        <p className="mb-2 max-w-[68ch] text-quiet">
          Each line is one column of the merged file. If two headings mean the same thing, choose them on the same line.
        </p>
        <TableFrame label="How the columns line up">
          <table className="grid-table">
            <thead>
              <tr><th>Merged file</th>{names.map((name, i) => <th key={i}>{name}</th>)}</tr>
            </thead>
            <tbody>
              {columns.map((column, at) => (
                <tr key={at}>
                  <th scope="row" className="align-middle!">{column.name}</th>
                  {column.from.map((from, file) => (
                    <td key={file}>
                      <select
                        className={`field ${from === null ? "text-quiet" : ""}`}
                        aria-label={`${column.name}, from ${names[file]}`}
                        value={from ?? ""}
                        onChange={(e) => setOptions({ ...options, columns: assign(columns, at, file, e.target.value === "" ? null : Number(e.target.value)) })}
                      >
                        <option value="">Leave empty</option>
                        {report.each[file].columns.map((_, i) => <option key={i} value={i}>{columnName(report.each[file].columns, i)}</option>)}
                      </select>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </div>
      {preview.leftOut.length > 0 && (
        <div className="border-l-4 border-care bg-care-bg px-3 py-2 text-care" role="status">
          <p>These columns won’t be in the merged file:</p>
          <ul className="mt-1 space-y-1">
            {preview.leftOut.map(({ file, column }) => {
              const name = columnName(report.each[file].columns, column);
              return (
                <li key={`${file}-${column}`} className="flex flex-wrap items-center gap-x-4">
                  <span><strong>{name}</strong> from {names[file]}</span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setOptions({ ...options, columns: [...columns, { name, from: names.map((_, i) => (i === file ? column : null)) }] })}
                  >
                    Add {name} as its own column
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div>
        <Check checked={options.source} onChange={(source) => setOptions({ ...options, source })} hint="Adds a column called source_file at the end.">
          Say which file each row came from
        </Check>
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => setOptions({ ...options, exact })} />
      </div>
    </div>
  );
}

function Preview({ options, preview, names }: { options: MergeOptions; preview: MergePreview; names: string[] }) {
  return (
    <div className="space-y-3">
      <p>The first rows from each file. “Empty” marks a column that file doesn’t have.</p>
      <TableFrame label="Merged rows">
        <table className="grid-table">
          <thead>
            <tr>
              <th>From</th>
              {options.columns.map((c, i) => <th key={i}>{c.name}</th>)}
              {options.source && <th>source_file</th>}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, i) => (
              <tr key={i}>
                <td>{names[row.file]}, line {formatCount(row.line)}</td>
                {row.cells.map((cell, j) => (
                  <td key={j}>{options.columns[j]?.from[row.file] === null ? <span className="text-quiet">Empty</span> : <Visible text={cell} />}</td>
                ))}
                {options.source && <td><span className="now">{names[row.file]}</span></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

const ui: ToolUi<MergeReport, MergeOptions, MergePreview> = {
  id: "merge",
  sample,
  several: { least: 2, most: limits.mergeFiles },
  initialOptions: (r, previous) => ({ columns: r.columns, source: previous?.source ?? false, exact: previous?.exact ?? false }),
  headline: (r) => {
    const partial = r.columns.filter((c) => c.from.some((f) => f === null)).length;
    const total = `${plural(r.each.length, "file")} with ${plural(totalRows(r), "row")}`;
    return partial ? `${total}, and ${plural(partial, "column")} that ${partial === 1 ? "isn’t" : "aren’t"} in every file.` : `${total}, all with the same columns.`;
  },
  findings: (r) => {
    const findings: Finding[] = [];
    const partial = r.columns.filter((c) => c.from.some((f) => f === null));
    if (partial.length)
      findings.push({
        tone: "care",
        text: `Not in every file: ${partial.slice(0, 12).map((c) => c.name).join(", ")}${partial.length > 12 ? `, and ${partial.length - 12} more` : ""}. Rows without a value get an empty cell.`,
      });
    if (r.similar.length)
      findings.push({
        tone: "care",
        text: `Matched although the headings are spelled differently: ${r.similar.slice(0, 8).map((s) => `${s.name} with ${s.as}`).join(", ")}${r.similar.length > 8 ? `, and ${r.similar.length - 8} more` : ""}. Change any that are wrong below.`,
      });
    if (r.extraRows)
      findings.push({
        tone: "problem",
        text: <>{plural(r.extraRows, "row")} {r.extraRows === 1 ? "has" : "have"} more values than headings. {r.extraRows === 1 ? "It goes" : "They go"} to a separate file, or you can <ToolLink to="columns">repair the columns</ToolLink> first.</>,
      });
    if (!findings.length) findings.push({ tone: "ok", text: "The headings match exactly." });
    return findings;
  },
  settingsTitle: "Adjust the merge",
  Settings,
  Preview,
  blocked: () => null,
  outputRows: (r) => totalRows(r) - r.extraRows,
  rowsNoun: "merged rows",
  next: () => ({ to: "duplicates", text: "The same row could be in more than one file. Check the merged file for duplicates.", pass: "result" }),
};

export const MergeTool = () => <ToolShell ui={ui} />;
