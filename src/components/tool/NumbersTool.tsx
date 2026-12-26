"use client";

import { formatCount, plural } from "@/lib/format";
import { type Mark, mixesNumbers, type NumberColumn, type NumbersOptions, type NumbersPreview, type NumbersReport, provenMark, provenMarks } from "@/lib/tools/numbers";
import { columnName } from "@/lib/tools/shared";
import { Choice, ColumnChecks, FormulaCheck, TableFrame, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      [
        "invoice,customer,amount,discount,weight_kg",
        '1001,Harbor Goods,"$1,200.00",10%,"2,5"',
        '1002,Northlight,"€1.250,50",5%,"1,250"',
        "1003,Mia Cole,980,0%,3",
        "1004,Ivo Brandt,(45.00),,\"0,75\"",
        '1005,Noor Aziz,"$2,310.75",12.5%,"12,4"',
        "1006,Tom Wu,on request,,1",
        "",
      ].join("\n"),
    ],
    "sample-invoices.csv",
  );

const sum = (r: NumbersReport, pick: (c: NumberColumn) => number) => r.columns.reduce((n, c) => n + pick(c), 0);

function Settings({ report, options, read, setOptions, reread }: SettingsProps<NumbersReport, NumbersOptions, NumbersPreview>) {
  const { columns } = report.facts;
  const set = (change: Partial<NumbersOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {report.columns.filter((c) => c.unclear).map((c) => {
        const proven = provenMark(c);
        const proof = proven
          ? `${plural(c[proven], "other number")} in this column can only have a ${proven} before the decimals, so that’s chosen for you.`
          : c.dot && c.comma
            ? "Other numbers in this column use both, so check where each came from."
            : "Nothing else in this column shows which is right.";
        return (
          <div key={c.index} className="border-l-4 border-care pl-4">
            <Choice
              legend={`${columnName(columns, c.index)}: what comes before the decimals?`}
              value={options.marks[c.index] ?? ""}
              onChange={(mark) => set({ marks: { ...options.marks, [c.index]: mark as Mark } })}
              options={[
                { value: "dot", label: "A dot", hint: "1,234 is one thousand two hundred thirty-four, and 1.234 is a bit over one." },
                { value: "comma", label: "A comma", hint: "1.234 is one thousand two hundred thirty-four, and 1,234 is a bit over one." },
                { value: "leave", label: "Leave unclear numbers as they are" },
              ]}
            />
            <p className="mt-1 text-quiet">{plural(c.unclear, "number")} could be read either way. {proof}</p>
          </div>
        );
      })}
      <Choice
        legend="Write numbers as"
        value={options.style}
        onChange={(style) => set({ style: style as Mark })}
        options={[
          { value: "dot", label: "1234.56", hint: "The safest choice for imports." },
          { value: "comma", label: "1234,56", hint: "For a spreadsheet set to a country that uses decimal commas." },
        ]}
      />
      {sum(report, (c) => c.percent) > 0 && (
        <Choice
          legend={`${plural(sum(report, (c) => c.percent), "value")} with a percent sign`}
          value={options.percent}
          onChange={(percent) => set({ percent: percent as NumbersOptions["percent"] })}
          options={[
            { value: "keep", label: "Keep the sign: 12.5%" },
            { value: "strip", label: "Remove the sign: 12.5" },
            { value: "divide", label: "Turn it into a fraction: 0.125" },
          ]}
        />
      )}
      {report.columns.some((c) => c.currencies.length) && (
        <Choice
          legend="Currency signs and codes"
          value={options.currency}
          onChange={(currency) => set({ currency: currency as NumbersOptions["currency"] })}
          options={[
            { value: "remove", label: "Remove them" },
            { value: "column", label: "Move them to a new column", hint: "So you still know which amounts are in which currency." },
          ]}
        />
      )}
      <div className="min-w-0 space-y-3">
        <ColumnChecks
          legend="Columns with numbers"
          hint="Leave out IDs, phone numbers, and postal codes."
          columns={columns.map((_, index) => ({ index, name: columnName(columns, index) }))}
          value={read.columns ?? report.columns.map((c) => c.index)}
          onChange={(next) => reread({ columns: next })}
        />
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => set({ exact })} />
      </div>
    </div>
  );
}

function Preview({ report, preview }: { report: NumbersReport; preview: NumbersPreview }) {
  const { columns } = report.facts;
  if (!report.columns.length) return <p>Choose a column with numbers above to see what will change.</p>;
  return (
    <div className="space-y-3">
      <p>Up to four examples of each way of writing a number, in file order.</p>
      {preview.added.length > 0 && <p>New at the end of each row: {preview.added.map((a) => a.name).join(", ")}.</p>}
      <TableFrame label="Numbers before and after">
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

export const numbersUi: ToolUi<NumbersReport, NumbersOptions, NumbersPreview> = {
  id: "numbers",
  sample,
  initialOptions: (r, previous) => ({
    style: previous?.style ?? "dot",
    percent: previous?.percent ?? "keep",
    currency: previous?.currency ?? (r.columns.some((c) => c.currencies.length > 1) ? "column" : "remove"),
    exact: previous?.exact ?? false,
    marks: { ...provenMarks(r.columns), ...previous?.marks },
  }),
  headline: (r) =>
    !r.columns.length
      ? "No column looks like it holds numbers."
      : r.problemRows
        ? `${formatCount(r.problemRows)} of ${plural(r.facts.rows, "row")} ${r.problemRows === 1 ? "has a number" : "have numbers"} that other programs may read as text.`
        : `Numbers in all ${plural(r.facts.rows, "row")} are written plainly.`,
  findings: (r) => {
    const findings = r.columns.flatMap((c): Finding[] => {
      const name = columnName(r.facts.columns, c.index);
      const own: Finding[] = [];
      const known = c.forms.filter((f) => f.form !== "unreadable");
      if (mixesNumbers(c))
        own.push({ tone: "problem", text: `${name} mixes ways of writing numbers, such as ${known.slice(0, 5).map((f) => f.example).join(" and ")}.` });
      if (c.currencies.length > 1) own.push({ tone: "problem", text: `${name} has amounts in more than one currency: ${c.currencies.slice(0, 6).join(", ")}. Don’t add them up before you convert them.` });
      if (c.unclear && !provenMark(c)) own.push({ tone: "problem", text: `${plural(c.unclear, "number")} in ${name} could mean thousands or decimals, like 1,234. You decide below; nothing is guessed.` });
      if (c.unreadable) own.push({ tone: "care", text: `${plural(c.unreadable, "value")} in ${name} ${c.unreadable === 1 ? "isn’t a number" : "aren’t numbers"} we can read. ${c.unreadable === 1 ? "It stays" : "They stay"} as written.` });
      return own;
    });
    return findings.length || !r.columns.length ? findings : [{ tone: "ok", text: `Each column writes its numbers one way: ${r.columns.slice(0, 8).map((c) => columnName(r.facts.columns, c.index)).join(", ")}.` }];
  },
  Settings,
  Preview,
  outputRows: (r) => r.facts.rows,
  rowsNoun: "rows with plain numbers",
  next: () => ({ to: "template", text: "Importing this somewhere? Put the columns in the order that program asks for.", pass: "result" }),
};

export const NumbersTool = () => <ToolShell ui={numbersUi} />;
