"use client";

import { formatCount, plural } from "@/lib/format";
import type { LookupOptions, LookupPreview, LookupReport, LookupSample, Pair } from "@/lib/tools/lookup";
import { columnName } from "@/lib/tools/shared";
import { Check, Choice, ColumnChecks, FormulaCheck, TableFrame, ToolLink, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () => [
  new File(["order,sku,qty\n1001,00412,2\n1002,00087,1\n1003,10020,12\n1004,00412,1\n1005,77777,3\n"], "sample-orders.csv"),
  new File(["Item no,Name,Price\n00412,Desk lamp,19.90\n00087,Oak shelf,45.00\n10020,Wall hook,4.50\n10031,Mirror,60.00\n"], "sample-price-list.csv"),
];

const otherColumns = (r: LookupReport, pairs: Pair[]) => r.each[1].columns.map((_, i) => i).filter((i) => !pairs.some(([, b]) => b === i));

function PairRow({ report, pair, names, label, onChange, onRemove }: { report: LookupReport; pair: Pair; names: string[]; label: string; onChange(pair: Pair): void; onRemove?(): void }) {
  const pick = (side: 0 | 1) => (
    <label className="min-w-0 grow basis-52">
      <span className="mb-1 block break-words text-quiet">Column in {names[side]}</span>
      <select className="field w-full" aria-label={`${label}, column in ${names[side]}`} value={pair[side]} onChange={(e) => onChange(side ? [pair[0], Number(e.target.value)] : [Number(e.target.value), pair[1]])}>
        {report.each[side].columns.map((_, i) => <option key={i} value={i}>{columnName(report.each[side].columns, i)}</option>)}
      </select>
    </label>
  );
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      {pick(0)}
      {pick(1)}
      {onRemove && <button type="button" className="btn-link min-h-11" aria-label={`Remove ${label.toLowerCase()}`} onClick={onRemove}>Remove</button>}
    </div>
  );
}

function Settings({ report, options, read, names, setOptions, reread }: SettingsProps<LookupReport, LookupOptions, LookupPreview>) {
  const pairs = read.pairs ?? report.pairs;
  const other = report.each[1].columns;
  const set = (change: Partial<LookupOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="space-y-6">
      <fieldset className="min-w-0 space-y-3">
        <legend className="mb-1 font-semibold">Match rows where these are the same</legend>
        {pairs.map((pair, i) => (
          <PairRow
            key={i}
            report={report}
            pair={pair}
            names={names}
            label={pairs.length > 1 ? `Match ${i + 1}` : "Match"}
            onChange={(next) => reread({ pairs: pairs.map((p, j) => (j === i ? next : p)) })}
            onRemove={pairs.length > 1 ? () => reread({ pairs: pairs.filter((_, j) => j !== i) }) : undefined}
          />
        ))}
        <button type="button" className="btn-link" onClick={() => reread({ pairs: [...pairs, [0, 0]] })}>Match by one more column</button>
      </fieldset>
      <div className="grid gap-6 md:grid-cols-2">
        <ColumnChecks
          legend="Columns to add"
          hint={`They come from ${names[1]}, and go after the columns you have.`}
          columns={other.map((_, index) => ({ index, name: columnName(other, index) }))}
          value={options.add}
          required={false}
          onChange={(add) => set({ add })}
        />
        <div>
          <Check checked={read.trim ?? false} onChange={(trim) => reread({ trim })}>Ignore spaces before and after IDs</Check>
          <Check checked={read.ignoreCase ?? false} onChange={(ignoreCase) => reread({ ignoreCase })}>Ignore capital letters</Check>
          <Check checked={read.ignoreZeros ?? false} onChange={(ignoreZeros) => reread({ ignoreZeros })} hint="00412 and 412 then count as the same ID.">Ignore leading zeros</Check>
        </div>
        {report.repeated > 0 && (
          <div className="border-l-4 border-care pl-4">
            <Choice
              legend="When an ID is on several rows of the second file"
              value={options.repeated}
              onChange={(repeated) => set({ repeated: repeated as LookupOptions["repeated"] })}
              options={[
                { value: "first", label: "Use the first row", hint: "What VLOOKUP does." },
                { value: "last", label: "Use the last row" },
                { value: "every", label: "Make a row for each match", hint: `Adds ${plural(report.more, "row")}. Amounts from your main file will repeat.` },
                { value: "empty", label: "Leave the added cells empty" },
              ]}
            />
          </div>
        )}
        <div className="space-y-3">
          {report.unmatched > 0 && (
            <Choice
              legend={`${plural(report.unmatched, "row")} without a match`}
              value={options.unmatched}
              onChange={(unmatched) => set({ unmatched: unmatched as LookupOptions["unmatched"] })}
              options={[{ value: "keep", label: "Keep them, with empty cells" }, { value: "separate", label: "Save them in a separate file" }]}
            />
          )}
          <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => set({ exact })} />
        </div>
      </div>
    </div>
  );
}

const say: Record<LookupSample["status"], string> = {
  matched: "Matched", none: "No match", blank: "No ID in this row", repeated: "Several rows have this ID", undecided: "Waiting for you",
};

function Preview({ report, preview }: { report: LookupReport; preview: LookupPreview }) {
  return (
    <div className="space-y-3">
      <p>Examples of rows with a match, without one, and with several. The highlighted values are new.</p>
      <TableFrame label="Rows with the added columns">
        <table className="grid-table" data-testid="after">
          <thead>
            <tr>
              <th>Line</th>
              {report.pairs.map(([a], i) => <th key={i}>{columnName(report.facts.columns, a)}</th>)}
              {preview.added.map((name, i) => <th key={`a${i}`}>{name}</th>)}
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, i) => (
              <tr key={i}>
                <td>{formatCount(row.line)}</td>
                {row.key.map((cell, j) => <td key={j}><Visible text={cell} /></td>)}
                {preview.added.map((_, j) => <td key={`a${j}`}>{row.added?.[j] ? <span className="now"><Visible text={row.added[j]} /></span> : <span className="font-sans text-quiet">empty</span>}</td>)}
                <td className="font-sans"><span className={row.status === "matched" ? undefined : "text-care"}>{say[row.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

export const lookupUi: ToolUi<LookupReport, LookupOptions, LookupPreview> = {
  id: "lookup",
  sample,
  several: { least: 2, most: 2, roles: ["Main file", "File to look in"], swap: "Swap the two files" },
  initialOptions: (r, previous) => {
    const able = otherColumns(r, r.pairs);
    const kept = previous?.add.filter((i) => i < r.each[1].columns.length);
    return { add: kept?.length ? kept : able, repeated: previous?.repeated ?? "", unmatched: previous?.unmatched ?? "keep", exact: previous?.exact ?? false };
  },
  headline: (r) => {
    const rows = r.matched + r.unmatched;
    if (rows === 1) return r.matched ? "Your one row has a match." : "Your one row has no match.";
    return r.unmatched ? `${formatCount(r.matched)} of ${plural(rows, "row")} ${r.matched === 1 ? "has" : "have"} a match.` : `All ${plural(rows, "row")} have a match.`;
  },
  findings: (r) => {
    const [main, other] = r.each;
    const findings: Finding[] = [{ tone: "ok", text: `Matched by ${r.pairs.map(([a, b]) => `${columnName(main.columns, a)} in your main file and ${columnName(other.columns, b)} in the other`).join(", and ")}. Check that this is the right pair.` }];
    if (r.nearly) findings.push({ tone: "problem", text: `${plural(r.nearly, "more row")} would match if spaces, capital letters, or leading zeros were ignored. You can turn that on below.` });
    const missing = r.unmatched - r.nearly - r.blankKeys;
    if (missing > 0) findings.push({ tone: "care", text: `${plural(missing, "row")} ${missing === 1 ? "has an ID that isn’t" : "have IDs that aren’t"} in the second file.` });
    if (r.blankKeys) findings.push({ tone: "care", text: `${plural(r.blankKeys, "row")} ${r.blankKeys === 1 ? "has" : "have"} no ID, so there’s nothing to match.` });
    if (r.repeated) findings.push({ tone: "problem", text: `${plural(r.repeated, "row")} ${r.repeated === 1 ? "has an ID" : "have IDs"} that the second file lists more than once, with different values. You decide below; nothing is guessed.` });
    if (r.unused) findings.push({ tone: "care", text: `${plural(r.unused, "row")} of the second file ${r.unused === 1 ? "isn’t" : "aren’t"} used, because no row in your main file asks for ${r.unused === 1 ? "it" : "them"}.` });
    if (r.extraRows) findings.push({ tone: "problem", text: <>{plural(r.extraRows, "row")} of your main file {r.extraRows === 1 ? "has" : "have"} more values than headings. {r.extraRows === 1 ? "It goes" : "They go"} to a separate file, or you can <ToolLink to="columns">repair the columns</ToolLink> first.</> });
    if (r.otherExtraRows) findings.push({ tone: "problem", text: <>{plural(r.otherExtraRows, "row")} of the second file {r.otherExtraRows === 1 ? "has" : "have"} more values than headings, so {r.otherExtraRows === 1 ? "its" : "their"} values may sit in the wrong column. <ToolLink to="columns">Repair the columns</ToolLink> first.</> });
    return findings;
  },
  settingsTitle: "Adjust the match",
  Settings,
  Preview,
  outputRows: (_, p) => p.total,
  rowsNoun: "rows",
  next: () => ({ to: "zeros", text: "Opening the result in Excel? Make a workbook that keeps SKUs and long IDs intact.", pass: "result" }),
};

export const LookupTool = () => <ToolShell ui={lookupUi} />;
