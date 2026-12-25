"use client";

import type { ReactNode } from "react";
import { formatCount, plural } from "@/lib/format";
import { type ColumnsOptions, type ColumnsPreview, type ColumnsReport, type FixedRow, type IssueKind, issueKinds } from "@/lib/tools/columns";
import { Check, Choice, TableFrame, Visible } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const issueText: Record<IssueKind, { title: string; why: string }> = {
  extra: { title: "Too many columns", why: "Usually a comma inside a value that has no quotes around it." },
  short: { title: "Too few columns", why: "Values are missing, or the row was cut off." },
  broken: { title: "Row split across lines", why: "A line break inside a value, with no quotes around it, cut the row in two." },
  unclosed: { title: "Missing closing quote", why: "A quote opens and never closes, so other programs swallow the rows after it." },
  stray: { title: "Quotes in the wrong place", why: "Quotes inside a value have to be doubled. Here they aren’t." },
  separator: { title: "Different separator", why: "These rows use another character between values than the rest of the file." },
  trailing: { title: "Extra separators at the end", why: "The row ends with separators and no values after them." },
};

const sample = () =>
  new File(
    [
      [
        "id,name,city,email,qty,joined",
        "1,Ada Park,Boston,ada@example.com,4,2026-01-02",
        "2,Lee, Sam,Denver,sam@example.com,2,2026-01-03",
        "3,Mia Cole,Austin,mia@example.com",
        '4,"Ivo Brandt,Miami,ivo@example.com,1,2026-01-05',
        '5,"Noor "No" Aziz",Reno,noor@example.com,7,2026-01-06',
        "6,Tom Wu,Salt Lake",
        "City,tom@example.com,3,2026-01-07",
        "7;Ana Ruiz;Tampa;ana@example.com;9;2026-01-08",
        "8,Kai Ito,Omaha,kai@example.com,5,2026-01-09,,",
        '9,"Eve Lund",Provo,eve@example.com,6,2026-01-10',
        "",
      ].join("\n"),
    ],
    "sample-signups.csv",
  );

function Settings({ report, options, setOptions, reread }: SettingsProps<ColumnsReport, ColumnsOptions, ColumnsPreview>) {
  const set = (change: Partial<ColumnsOptions>) => setOptions({ ...options, ...change });
  const { counts, facts } = report;
  const sizes = [...new Set([report.headerColumns, report.expected, ...report.widths.map((w) => w.columns)])]
    .filter((n) => n >= report.headerColumns || n === report.expected)
    .sort((a, b) => a - b);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {counts.extra > 0 && (
        <div>
          <Choice
            legend={`${plural(counts.extra, "row")} with too many columns`}
            value={options.extra}
            onChange={(extra) => set({ extra: extra as ColumnsOptions["extra"] })}
            options={[
              { value: "aside", label: "Move to a separate file for me to check", hint: "Nothing is guessed. Line numbers are included." },
              { value: "merge", label: "Join the extra pieces into one column", hint: "Best when the same column always has the stray comma." },
              { value: "keep", label: "Leave as they are" },
            ]}
          />
          {options.extra === "merge" && (
            <label className="mt-2 block pl-8">
              <span className="mb-1 block font-semibold">Column with the stray comma</span>
              <select className="field max-w-full" value={options.mergeColumn} onChange={(e) => set({ mergeColumn: Number(e.target.value) })}>
                {facts.columns.map((name, i) => (
                  <option key={i} value={i}>
                    {name || `Column ${i + 1}`}{report.suggestedMerge === i ? " (best match)" : ""}
                  </option>
                ))}
              </select>
              {report.suggestedMerge === null && <span className="mt-1 block text-care">The data doesn’t show which column it is. Check the preview.</span>}
            </label>
          )}
        </div>
      )}
      {counts.short > 0 && (
        <Choice
          legend={`${plural(counts.short, "row")} with too few columns`}
          value={options.short}
          onChange={(short) => set({ short: short as ColumnsOptions["short"] })}
          options={[
            { value: "pad", label: "Add empty cells at the end", hint: "Check the preview. If a value is missing from the middle, the rest will sit one column off." },
            { value: "aside", label: "Move to a separate file for me to check" },
            { value: "keep", label: "Leave as they are" },
          ]}
        />
      )}
      {counts.broken > 0 && (
        <Choice
          legend={`${plural(counts.broken, "row")} split across lines`}
          value={options.join}
          onChange={(join) => set({ join: join as ColumnsOptions["join"] })}
          options={[
            { value: "\n", label: "Rejoin and keep the line break inside the cell" },
            { value: " ", label: "Rejoin with a space" },
          ]}
        />
      )}
      <div className="space-y-3">
        {report.cellBreakRows > 0 && (
          <Check checked={options.cellBreaks === "space"} onChange={(on) => set({ cellBreaks: on ? "space" : "keep" })} hint="They’re valid, but some import tools reject them.">
            Replace line breaks inside cells with spaces ({plural(report.cellBreakRows, "row")})
          </Check>
        )}
        {report.formulaRows > 0 && (
          <Check checked={!options.exact} onChange={(safe) => set({ exact: !safe })} hint="Adds an apostrophe to cells that a spreadsheet could run as a formula. Turn this off for an exact copy.">
            Make formulas safe in {plural(report.formulaRows, "row")}
          </Check>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold">Each row should have</span>
          <select className="field" value={report.expected} onChange={(e) => reread({ expected: Number(e.target.value) })}>
            {sizes.map((n) => (
              <option key={n} value={n}>{plural(n, "column")}{n === report.headerColumns ? " (like the header)" : ""}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function Issue({ row, columns }: { row: FixedRow; columns: string[] }) {
  const marked = new Set(row.highlighted);
  return (
    <li className="px-4 py-3">
      <p className="mb-1 font-semibold">Line {formatCount(row.line)}</p>
      <p className="mb-2 font-mono text-[0.9375rem] break-words"><span className="was no-underline!"><Visible text={row.raw} /></span></p>
      {row.cells ? (
        <TableFrame label={`Line ${row.line} after the fix`} tall={false}>
          <table className="grid-table">
            <thead><tr>{row.cells.map((_, i) => <th key={i}>{columns[i] ?? "No heading"}</th>)}</tr></thead>
            <tbody>
              <tr>
                {row.cells.map((cell, i) => (
                  <td key={i}>
                    {marked.has(i) ? <span className="now">{cell ? <Visible text={cell} /> : "empty"}</span> : <Visible text={cell} />}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </TableFrame>
      ) : (
        <p className="text-care">Goes to the review file, unchanged.</p>
      )}
    </li>
  );
}

function Preview({ report, preview }: { report: ColumnsReport; preview: ColumnsPreview }): ReactNode {
  const found = issueKinds.filter((kind) => report.counts[kind] > 0);
  if (!found.length) return <p>Nothing to repair. Every row has {plural(report.expected, "column")} and valid quotes.</p>;
  return (
    <div className="space-y-3">
      <p>The red line is the original. The table below it is the repaired row.</p>
      {found.map((kind) => (
        <details key={kind} open={found.length <= 2 || report.counts[kind] <= 3} className="rounded-md border border-rule">
          <summary className="px-4 py-3">
            <strong>{issueText[kind].title}</strong>: {plural(report.counts[kind], "row")}
            <span className="block pl-4 text-quiet">{issueText[kind].why}</span>
          </summary>
          <ul className="max-h-[32rem] divide-y divide-rule overflow-y-auto border-t border-rule" tabIndex={0} aria-label={issueText[kind].title}>
            {preview.samples[kind].map((row) => <Issue key={row.line} row={row} columns={report.facts.columns} />)}
          </ul>
          {report.counts[kind] > preview.samples[kind].length && (
            <p className="border-t border-rule px-4 py-2 text-quiet">Showing the first {preview.samples[kind].length}. The rest are handled the same way.</p>
          )}
        </details>
      ))}
    </div>
  );
}

const ui: ToolUi<ColumnsReport, ColumnsOptions, ColumnsPreview> = {
  id: "columns",
  sample,
  initialOptions: (report) => ({
    extra: "aside",
    mergeColumn: report.suggestedMerge ?? 0,
    short: "pad",
    join: "\n",
    cellBreaks: "keep",
    exact: false,
  }),
  headline: (r) =>
    r.problemRows
      ? `${formatCount(r.problemRows)} of ${plural(r.facts.rows, "row")} ${r.problemRows === 1 ? "has" : "have"} a problem.`
      : `All ${plural(r.facts.rows, "row")} have ${plural(r.expected, "column")}.`,
  findings: (r) => {
    const common = r.widths[0];
    const mismatch = common && common.columns !== r.expected && common.rows > r.facts.rows / 2;
    return [
      ...issueKinds
        .filter((kind) => r.counts[kind] > 0)
        .map((kind) => ({ tone: "problem" as const, text: `${issueText[kind].title.toLowerCase()} in ${plural(r.counts[kind], "row")}.` })),
      ...(mismatch
        ? [{ tone: "care" as const, text: `Most rows have ${plural(common.columns, "column")}, but the header has ${formatCount(r.headerColumns)}. If the header is what’s wrong, change “Each row should have” below.` }]
        : []),
      ...(r.facts.mixedLineEndings
        ? [{ tone: "care" as const, text: "This file mixes different kinds of line endings. The download will use one kind throughout." }]
        : []),
      ...(r.problemRows ? [] : [{ tone: "ok" as const, text: "Quotes and separators are consistent too." }]),
    ];
  },
  Settings,
  Preview,
  blocked: () => null,
  outputRows: ({ facts }, preview) => facts.rows - preview.toReview,
  rowsNoun: "corrected rows",
  next: (r) =>
    r.facts.rows > 100_000
      ? { to: "split", text: "Still too big to import? Split the corrected file, with the header in every part.", pass: "result" }
      : { to: "zeros", text: "Opening this in Excel? Make a workbook that keeps ZIP codes and long IDs intact.", pass: "result" },
};

export const ColumnsTool = () => <ToolShell ui={ui} />;
