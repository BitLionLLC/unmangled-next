"use client";

import { useId } from "react";
import { formatCount, plural } from "@/lib/format";
import type { DuplicatesOptions, DuplicatesPreview, DuplicatesReport } from "@/lib/tools/duplicates";
import { columnName } from "@/lib/tools/shared";
import { Check, Choice, ColumnChecks, FormulaCheck, TableFrame, Visible } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      [
        "id,name,email,city,phone",
        "101,Ada Park,ada@example.com,Boston,555-0101",
        "102,Sam Lee,sam@example.com,Denver,",
        "103,Mia Cole,mia@example.com,Austin,555-0103",
        "101,Ada Park,ada@example.com,Boston,555-0101",
        "104,Sam Lee,Sam@Example.com ,Denver,555-0102",
        "105,Ivo Brandt,ivo@example.com,Miami,555-0105",
        "103,Mia Cole,mia@example.com,Austin,555-0103",
        "106,No Email,,Reno,555-0106",
        "",
      ].join("\n"),
    ],
    "sample-contacts.csv",
  );

function Settings({ report, options, read, setOptions, reread }: SettingsProps<DuplicatesReport, DuplicatesOptions, DuplicatesPreview>) {
  const { columns } = report.facts;
  const all = columns.map((_, i) => i);
  const value = read.columns ?? all;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <ColumnChecks
          legend="Rows are duplicates when these columns match"
          columns={columns.map((_, index) => ({ index, name: columnName(columns, index) }))}
          value={value}
          onChange={(next) => reread({ columns: next.length === all.length ? undefined : next })}
        />
        {value.length > 1 ? (
          <button type="button" className="btn-link" onClick={() => reread({ columns: [value[0]] })}>
            Compare only the first column
          </button>
        ) : (
          columns.length > 1 && (
            <button type="button" className="btn-link" onClick={() => reread({ columns: undefined })}>
              Compare every column
            </button>
          )
        )}
      </div>
      <div className="space-y-4">
        <div>
          <Check checked={read.trim ?? false} onChange={(trim) => reread({ trim })}>Ignore spaces before and after values</Check>
          <Check checked={read.ignoreCase ?? false} onChange={(ignoreCase) => reread({ ignoreCase })} hint="Ada@Example.com and ada@example.com count as the same.">
            Ignore capital letters
          </Check>
        </div>
        <Choice
          legend="From each group, keep"
          value={options.keep}
          onChange={(keep) => setOptions({ ...options, keep: keep as DuplicatesOptions["keep"], picks: {} })}
          options={[
            { value: "first", label: "The first row" },
            { value: "last", label: "The last row", hint: "Best when newer rows are added at the end." },
            { value: "fullest", label: "The row with the most filled cells", hint: "The first one wins a tie." },
          ]}
        />
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => setOptions({ ...options, exact })} />
      </div>
    </div>
  );
}

function Preview({
  report,
  options,
  preview,
  setOptions,
}: {
  report: DuplicatesReport;
  options: DuplicatesOptions;
  preview: DuplicatesPreview;
  setOptions(options: DuplicatesOptions): void;
}) {
  const name = useId();
  const { columns } = report.facts;
  if (!preview.groups.length) return <p>No rows match in the columns you chose, so nothing will be removed.</p>;
  const compared = new Set(report.columns);
  return (
    <div className="space-y-4">
      <p>The marked row stays. To keep another one, choose it.</p>
      {preview.groups.map(({ kept: ruled, ...group }) => ({ ...group, kept: options.picks[group.id] ?? ruled })).map((group) => (
        <fieldset key={group.id} className="min-w-0">
          <legend className="mb-1 font-semibold">Group {formatCount(group.id + 1)}: {plural(group.size, "matching row")}</legend>
          <TableFrame label={`Group ${group.id + 1}`} tall={false}>
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Keep</th>
                  <th>Line</th>
                  {columns.map((_, i) => <th key={i} className={compared.has(i) ? "underline" : ""}>{columnName(columns, i)}</th>)}
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => {
                  const kept = row.row === group.kept;
                  return (
                    <tr key={row.row}>
                      <td>
                        <input
                          type="radio"
                          name={`${name}-${group.id}`}
                          checked={kept}
                          aria-label={`Keep line ${row.line}`}
                          onChange={() => setOptions({ ...options, picks: { ...options.picks, [group.id]: row.row } })}
                        />
                      </td>
                      <td>{formatCount(row.line)}</td>
                      {row.cells.map((cell, i) => <td key={i}>{cell && <span className={kept ? "now" : "was"}><Visible text={cell} /></span>}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
          {group.size > group.rows.length && <p className="mt-1 text-quiet">Showing the first {group.rows.length} rows of this group.</p>}
          {!group.rows.some((r) => r.row === group.kept) && <p className="mt-1 text-care">The row that stays is further down than the ones shown.</p>}
        </fieldset>
      ))}
      {report.groups > preview.groups.length && (
        <p className="text-quiet">
          Showing the first {preview.groups.length} of {plural(report.groups, "group")}. The rest follow the rule you chose above.
        </p>
      )}
    </div>
  );
}

export const duplicatesUi: ToolUi<DuplicatesReport, DuplicatesOptions, DuplicatesPreview> = {
  id: "duplicates",
  sample,
  initialOptions: (_, previous) => ({ keep: previous?.keep ?? "first", picks: {}, exact: previous?.exact ?? false }),
  headline: (r) =>
    r.duplicateRows
      ? `${formatCount(r.duplicateRows)} of ${plural(r.facts.rows, "row")} ${r.duplicateRows === 1 ? "is a duplicate" : "are duplicates"}.`
      : `None of the ${plural(r.facts.rows, "row")} are duplicates.`,
  findings: (r) => {
    const every = r.columns.length === r.facts.columns.length;
    const what = every ? "every column" : r.columns.map((i) => columnName(r.facts.columns, i)).join(", ");
    return [
      r.duplicateRows
        ? { tone: "problem", text: `${plural(r.groups, "group")} of rows match in ${what}. One row from each stays.` }
        : { tone: "ok", text: `Compared by ${what}.${every ? " To find near matches, compare fewer columns below." : ""}` },
      ...(r.blankKeyRows && !every
        ? [{ tone: "care" as const, text: `${plural(r.blankKeyRows, "row")} ${r.blankKeyRows === 1 ? "has" : "have"} nothing in ${r.columns.length === 1 ? "that column" : "those columns"}. ${r.blankKeyRows === 1 ? "It stays" : "They all stay"}, because blank doesn’t mean the same.` }]
        : []),
    ];
  },
  Settings,
  Preview,
  outputRows: (r) => r.facts.rows - r.duplicateRows,
  rowsNoun: "remaining rows",
  next: () => ({ to: "compare", text: "Have an earlier version of this list? See what changed since then.", pass: "result" }),
};

export const DuplicatesTool = () => <ToolShell ui={duplicatesUi} />;
