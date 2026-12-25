"use client";

import { formatCount, plural } from "@/lib/format";
import type { DatesOptions, DatesPreview, DatesReport, DateStyle } from "@/lib/tools/dates";
import { columnName } from "@/lib/tools/shared";
import { Choice, ColumnChecks, FormulaCheck, TableFrame, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      [
        "order,customer,ordered,shipped",
        "1001,Ada Park,2026-01-14,15 Jan 2026",
        "1002,Sam Lee,25/01/2026,2026-01-27",
        "1003,Mia Cole,03/04/2026,2026-04-05",
        "1004,Ivo Brandt,2/5/2026,\"May 4, 2026\"",
        "1005,Noor Aziz,18.02.26,2026-02-20",
        "1006,Tom Wu,30/02/2026,",
        "1007,Ana Ruiz,06/06/2026,8 June 2026",
        "",
      ].join("\n"),
    ],
    "sample-orders.csv",
  );

function Settings({ report, options, read, setOptions, reread }: SettingsProps<DatesReport, DatesOptions, DatesPreview>) {
  const { columns } = report.facts;
  const set = (change: Partial<DatesOptions>) => setOptions({ ...options, ...change });
  const sum = (pick: (c: DatesReport["columns"][number]) => number) => report.columns.reduce((n, c) => n + pick(c), 0);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {report.columns.filter((c) => c.unclear).map((c) => {
        const proof =
          c.dayFirst && !c.monthFirst
            ? `${plural(c.dayFirst, "other date")} in this column can only be day first.`
            : c.monthFirst && !c.dayFirst
              ? `${plural(c.monthFirst, "other date")} in this column can only be month first.`
              : c.dayFirst
                ? "Other dates in this column use both orders, so check where each came from."
                : "Nothing else in this column shows which is right.";
        return (
          <div key={c.index} className="border-l-4 border-care pl-4">
            <Choice
              legend={`${columnName(columns, c.index)}: how should 03/04/2026 be read?`}
              value={options.order[c.index] ?? ""}
              onChange={(order) => set({ order: { ...options.order, [c.index]: order as "dmy" } })}
              options={[
                { value: "dmy", label: "Day first: 3 April 2026" },
                { value: "mdy", label: "Month first: March 4, 2026" },
                { value: "leave", label: "Leave unclear dates as they are" },
              ]}
            />
            <p className="mt-1 text-quiet">{plural(c.unclear, "date")} could be read either way. {proof}</p>
          </div>
        );
      })}
      <Choice
        legend="Write dates as"
        value={options.style}
        onChange={(style) => set({ style: style as DateStyle })}
        options={[
          { value: "iso", label: "2026-04-03", hint: "Year first. The safest choice for imports." },
          { value: "dmy", label: "03/04/2026, day first" },
          { value: "mdy", label: "04/03/2026, month first" },
          { value: "long", label: "3 Apr 2026" },
        ]}
      />
      {sum((c) => c.shortYears) > 0 && (
        <Choice
          legend={`${plural(sum((c) => c.shortYears), "date")} with a two-digit year`}
          value={options.shortYears}
          onChange={(shortYears) => set({ shortYears: shortYears as DatesOptions["shortYears"] })}
          options={[
            { value: "50", label: "00–49 means 2000s, 50–99 means 1900s" },
            { value: "2000", label: "Always 2000s" },
            { value: "leave", label: "Leave them as they are" },
          ]}
        />
      )}
      {sum((c) => c.serials) > 0 && (
        <Choice
          legend={`${plural(sum((c) => c.serials), "value")} that may be Excel day numbers`}
          value={options.serials}
          onChange={(serials) => set({ serials: serials as DatesOptions["serials"] })}
          options={[
            { value: "leave", label: "Leave them as they are" },
            { value: "convert", label: "Turn them into dates", hint: "46115 becomes 3 April 2026." },
          ]}
        />
      )}
      <div className="min-w-0 space-y-3">
        <ColumnChecks
          legend="Columns with dates"
          columns={columns.map((_, index) => ({ index, name: columnName(columns, index) }))}
          value={read.columns ?? report.columns.map((c) => c.index)}
          onChange={(next) => reread({ columns: next })}
        />
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => set({ exact })} />
      </div>
    </div>
  );
}

function Preview({ report, preview }: { report: DatesReport; preview: DatesPreview }) {
  const { columns } = report.facts;
  if (!report.columns.length) return <p>Choose a column with dates above to see what will change.</p>;
  return (
    <div className="space-y-3">
      <p>Up to five examples of each format, in file order.</p>
      <TableFrame label="Dates before and after">
        <table className="grid-table">
          <thead><tr><th>Line</th><th>Column</th><th>Before</th><th>After</th><th>Note</th></tr></thead>
          <tbody>
            {preview.samples.map((s, i) => (
              <tr key={i}>
                <td>{formatCount(s.line)}</td>
                <td>{columnName(columns, s.column)}</td>
                <td>{s.status === "changed" ? <del className="was"><Visible text={s.before} /></del> : <Visible text={s.before} />}</td>
                <td>
                  {s.status === "changed" ? (
                    <ins className="now no-underline">{s.after}</ins>
                  ) : (
                    <span className={s.status === "same" ? "text-quiet" : "text-care"}>{s.status === "undecided" ? "Waiting for you" : "No change"}</span>
                  )}
                </td>
                <td className="font-sans">{s.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

const ui: ToolUi<DatesReport, DatesOptions, DatesPreview> = {
  id: "dates",
  sample,
  initialOptions: (_, previous) => previous ?? { style: "iso", order: {}, shortYears: "50", serials: "leave", exact: false },
  headline: (r) =>
    !r.columns.length
      ? "No column looks like it holds dates."
      : r.problemRows
        ? `${formatCount(r.problemRows)} of ${plural(r.facts.rows, "row")} ${r.problemRows === 1 ? "has a date" : "have dates"} that need${r.problemRows === 1 ? "s" : ""} attention.`
        : `Dates in all ${plural(r.facts.rows, "row")} use one format per column.`,
  findings: (r) =>
    r.columns.flatMap((c): Finding[] => {
      const name = columnName(r.facts.columns, c.index);
      const known = c.forms.filter((f) => f.form !== "unreadable" && f.form !== "serial");
      const findings: Finding[] = [];
      if (known.length > 1)
        findings.push({
          tone: "problem",
          text: `${name} mixes ${plural(known.length, "format")}: ${known.slice(0, 6).map((f) => `${f.example} (${plural(f.rows, "row")})`).join(", ")}${known.length > 6 ? ", and more" : ""}.`,
        });
      if (c.unclear) findings.push({ tone: "problem", text: `${plural(c.unclear, "date")} in ${name} could be day first or month first. You decide below; nothing is guessed.` });
      if (c.unreadable) findings.push({ tone: "care", text: `${plural(c.unreadable, "value")} in ${name} ${c.unreadable === 1 ? "isn’t a date" : "aren’t dates"} we can read, or ${c.unreadable === 1 ? "is a day that doesn’t" : "are days that don’t"} exist. ${c.unreadable === 1 ? "It stays" : "They stay"} as written.` });
      if (c.serials) findings.push({ tone: "care", text: `${plural(c.serials, "value")} in ${name} may be day numbers from Excel.` });
      if (!findings.length) findings.push({ tone: "ok", text: `${name} uses one clear format${c.forms[0] ? `, like ${c.forms[0].example}` : ""}.` });
      return findings;
    }),
  Settings,
  Preview,
  blocked: (r, preview) =>
    !r.columns.length
      ? "Choose which column holds dates first."
      : preview.undecided.length
        ? `Choose how to read the unclear dates in ${preview.undecided.map((i) => columnName(r.facts.columns, i)).join(" and ")} first. You can also leave them as they are.`
        : null,
  outputRows: (r) => r.facts.rows,
  rowsNoun: "rows with matching dates",
  next: () => ({ to: "duplicates", text: "Rows that looked different only because of their dates may now match. Check for duplicates.", pass: "result" }),
};

export const DatesTool = () => <ToolShell ui={ui} />;
