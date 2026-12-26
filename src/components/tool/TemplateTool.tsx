"use client";

import { useId, useRef, useState } from "react";
import type { Delimiter, Peek } from "@/lib/csv/read";
import { formatCount, plural } from "@/lib/format";
import { columnName } from "@/lib/tools/shared";
import { type Match, matchTemplate, ownColumns, type TemplateColumn, type TemplateOptions, type TemplatePreview, type TemplateReport } from "@/lib/tools/template";
import { request } from "@/lib/worker/client";
import { acceptFor } from "./DropZone";
import { Choice, FormulaCheck, TableFrame, ToolLink, Visible } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    ["Customer,E-mail,Tel,Town,Internal note\nAda Park,ada@example.com,555-0101,Boston,call back\nSam Lee,sam@example.com,555-0102,Denver,\nMia Cole,mia@example.com,,Austin,VIP\n"],
    "sample-customers.csv",
  );

/** Takes the headings of a template, from a file or from pasted text. */
function TemplatePicker({ report, options, setOptions }: Pick<SettingsProps<TemplateReport, TemplateOptions, TemplatePreview>, "report" | "options" | "setOptions">) {
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const { columns } = report.facts;
  const use = async (file: Blob) => {
    setError(null);
    try {
      const { columns: headings } = await request<Peek>({ op: "peek", blob: file, read: {}, rows: 0 }).promise;
      const named = headings.slice(0, headings.findLastIndex((h) => h.trim()) + 1);
      if (!named.length) return setError("There are no headings in the first row of this template.");
      // Text that was already typed for a column still counts.
      const fills = new Map(options.columns.map((c) => [c.name, c.fill]));
      setOptions({ ...options, given: true, columns: matchTemplate(named, columns).map((c) => ({ ...c, fill: fills.get(c.name) ?? "" })) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "This template couldn’t be read.");
    }
  };
  return (
    <div className="rounded-md border border-rule p-4">
      <h3 className="font-semibold">The template to match</h3>
      <p className="mt-1 mb-3 max-w-[68ch] text-quiet">Most import pages offer a sample file. Choose it here, or paste its headings. Only the first row is used, and it stays on this device too.</p>
      <input
        ref={input}
        type="file"
        accept={acceptFor(undefined, true)}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose the template file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void use(file);
        }}
      />
      <button type="button" className="btn btn-plain" onClick={() => input.current?.click()}>Choose the template</button>
      <label htmlFor={id} className="mt-4 mb-1 block font-semibold">Or paste the headings</label>
      <textarea ref={text} id={id} rows={2} spellCheck={false} autoComplete="off" placeholder="First Name,Last Name,Email,Phone" className="field w-full py-2 font-mono text-[0.9375rem]" />
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2">
        <button
          type="button"
          className="btn btn-plain"
          onClick={() => {
            const value = text.current?.value.trim() ?? "";
            if (!value) return setError("Paste the headings first.");
            // One heading on each line is how a column comes out of a web page.
            void use(new Blob([/[,;\t|]/.test(value) ? value : value.split(/\r?\n/).map((h) => `"${h.trim().replaceAll('"', '""')}"`).join(",")]));
          }}
        >
          Use these headings
        </button>
        {options.given && <button type="button" className="btn-link" onClick={() => setOptions({ ...options, given: false, columns: ownColumns(columns) })}>Go back to the file’s own columns</button>}
      </div>
      {error && <p role="alert" className="mt-3 text-was">{error}</p>}
    </div>
  );
}

const say: Record<Match, { text: string; style: string }> = {
  same: { text: "Same name", style: "text-now" },
  similar: { text: "Similar name. Check it.", style: "text-care" },
  chosen: { text: "Renamed", style: "text-quiet" },
  fixed: { text: "Same in every row", style: "text-quiet" },
  none: { text: "Will be empty", style: "text-care" },
};

function Settings({ report, options, preview, setOptions }: SettingsProps<TemplateReport, TemplateOptions, TemplatePreview>) {
  const { columns: own } = report.facts;
  const { columns } = options;
  const set = (next: TemplateColumn[]) => setOptions({ ...options, columns: next });
  const change = (at: number, part: Partial<TemplateColumn>) => set(columns.map((c, i) => (i === at ? { ...c, ...part } : c)));
  return (
    <div className="space-y-5">
      <TemplatePicker report={report} options={options} setOptions={setOptions} />
      <div>
        <h3 className="mb-1 font-semibold">Columns of the new file</h3>
        <TableFrame label="Columns of the new file" tall={false}>
          <table className="grid-table">
            <thead><tr><th>Heading</th><th>Values come from</th><th>If empty, write</th><th>Order</th></tr></thead>
            <tbody>
              {columns.map((column, i) => {
                const name = column.name.trim() || `column ${i + 1}`;
                const match = preview.matches[i];
                return (
                  <tr key={i}>
                    <td><input className="field w-40" aria-label={`Heading ${i + 1}`} value={column.name} spellCheck={false} autoComplete="off" onChange={(e) => change(i, { name: e.target.value })} /></td>
                    <td>
                      <select className={`field w-64 ${column.from === null ? "text-quiet" : ""}`} aria-label={`Source of ${name}`} value={column.from ?? ""} onChange={(e) => change(i, { from: e.target.value === "" ? null : Number(e.target.value) })}>
                        <option value="">Nothing</option>
                        {own.map((_, c) => <option key={c} value={c}>{columnName(own, c)}{report.examples[c] && `, such as ${report.examples[c]}`}</option>)}
                      </select>
                      {match && <span className={`mt-1 block font-sans ${say[match].style}`}>{say[match].text}</span>}
                    </td>
                    <td><input className="field w-36" aria-label={`Fill empty cells of ${name} with`} value={column.fill} spellCheck={false} autoComplete="off" onChange={(e) => change(i, { fill: e.target.value })} /></td>
                    <td className="font-sans">
                      <span className="flex min-h-11 items-center gap-3 whitespace-nowrap">
                        {i > 0 && <button type="button" className="btn-link" aria-label={`Move ${name} up`} onClick={() => set(columns.toSpliced(i - 1, 2, column, columns[i - 1]))}>Up</button>}
                        {i < columns.length - 1 && <button type="button" className="btn-link" aria-label={`Move ${name} down`} onClick={() => set(columns.toSpliced(i, 2, columns[i + 1], column))}>Down</button>}
                        <button type="button" className="btn-link" aria-label={`Remove ${name}`} onClick={() => set(columns.filter((_, j) => j !== i))}>Remove</button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
        <button type="button" className="btn-link mt-2" onClick={() => set([...columns, { name: "New column", from: null, fill: "" }])}>Add a column</button>
      </div>
      {preview.repeated.length > 0 && <p role="status" className="border-l-4 border-was bg-was-bg px-3 py-2 text-was">Used for more than one column: {preview.repeated.join(", ")}. Many programs reject a file like that.</p>}
      {preview.leftOut.length > 0 && (
        <div className="border-l-4 border-care bg-care-bg px-3 py-2 text-care" role="status">
          <p>These columns of your file won’t be in the new one:</p>
          <ul className="mt-1 space-y-1">
            {preview.leftOut.map((c) => (
              <li key={c} className="flex flex-wrap items-center gap-x-4">
                <strong className="break-all">{columnName(own, c)}</strong>
                <button type="button" className="btn-link" onClick={() => set([...columns, { name: columnName(own, c), from: c, fill: "" }])}>Add {columnName(own, c)} at the end</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Choice
          legend="Separate values with"
          value={options.delimiter}
          onChange={(delimiter) => setOptions({ ...options, delimiter: delimiter as Delimiter })}
          options={[{ value: ",", label: "Commas", hint: "What most programs expect." }, { value: ";", label: "Semicolons" }, { value: "\t", label: "Tabs" }, { value: "|", label: "Pipes" }]}
        />
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => setOptions({ ...options, exact })} />
      </div>
    </div>
  );
}

function Preview({ options, preview }: { options: TemplateOptions; preview: TemplatePreview }) {
  return (
    <div className="space-y-3">
      <p>The first rows of the new file.</p>
      <TableFrame label="The new file">
        <table className="grid-table" data-testid="after">
          <thead><tr><th>Line</th>{options.columns.map((c, i) => <th key={i}>{c.name}</th>)}</tr></thead>
          <tbody>
            {preview.rows.map((row) => (
              <tr key={row.line}>
                <td>{formatCount(row.line)}</td>
                {row.cells.map((cell, i) => <td key={i}>{preview.matches[i] === "fixed" ? <span className="now"><Visible text={cell} /></span> : <Visible text={cell} />}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

export const templateUi: ToolUi<TemplateReport, TemplateOptions, TemplatePreview> = {
  id: "template",
  sample,
  initialOptions: (r, previous) => {
    const columns = r.facts.columns;
    // The template still holds when the file is read another way, but its sources may have moved.
    const kept = previous?.given ? matchTemplate(previous.columns.map((c) => c.name), columns).map((c, i) => ({ ...c, fill: previous.columns[i].fill })) : ownColumns(columns);
    return { columns: kept, given: previous?.given ?? false, delimiter: previous?.delimiter ?? r.facts.delimiter, exact: previous?.exact ?? false };
  },
  headline: (r) => `${plural(r.facts.rows, "row")} with ${plural(r.facts.columns.length, "column")}, ready to arrange.`,
  findings: (r) => [
    { tone: "ok", text: "Add the template below, and columns with the same or a similar name are matched for you. Without one, you can rename, move, and remove columns by hand." },
    ...(r.extraRows
      ? [{ tone: "problem" as const, text: <>{plural(r.extraRows, "row")} {r.extraRows === 1 ? "has" : "have"} more values than headings. {r.extraRows === 1 ? "It goes" : "They go"} to a separate file, or you can <ToolLink to="columns">repair the columns</ToolLink> first.</> }]
      : []),
  ],
  settingsTitle: "Arrange the columns",
  Settings,
  Preview,
  outputRows: (r) => r.facts.rows - r.extraRows,
  rowsNoun: "rows for the import",
  next: () => ({ to: "duplicates", text: "Many programs refuse the same record twice. Check the new file for duplicates.", pass: "result" }),
};

export const TemplateTool = () => <ToolShell ui={templateUi} />;
