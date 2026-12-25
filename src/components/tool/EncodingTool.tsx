"use client";

import { formatCount, plural } from "@/lib/format";
import type { EncodingOptions, EncodingPreview, EncodingReport } from "@/lib/tools/encoding";
import { columnName, encodingNames } from "@/lib/tools/shared";
import { Check, Choice, FormulaCheck, TableFrame, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      [
        "id,name,city,note",
        "1,ZoÃ« Brandt,ZÃ¼rich,Prefers the cafÃ© on the corner",
        "2,JosÃ© Ruiz,MÃ¡laga,â€œCall before noonâ€\u009d",
        "3,Ada Park,Boston,No accents here",
        "4,FranÃ§ois Petit,OrlÃ©ans,Itâ€™s a gift",
        "5,S\ufffdren Holm,Aarhus,One letter was lost before this file was saved",
        "6,Łukasz Nowak,Kraków,Already correct",
        "",
      ].join("\n"),
    ],
    "sample-customers.csv",
  );

const converted = (r: EncodingReport) => r.facts.encoding !== "utf-8";

function Settings({ report, options, read, setOptions, reread }: SettingsProps<EncodingReport, EncodingOptions, EncodingPreview>) {
  const set = (change: Partial<EncodingOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {report.readings.length > 1 && (
        <Choice
          legend="Which one looks right?"
          value={read.encoding ?? report.facts.encoding}
          onChange={(encoding) => reread({ encoding: encoding as EncodingReport["facts"]["encoding"] })}
          options={report.readings.map(({ encoding, text }) => ({
            value: encoding,
            label: (
              <>
                {encodingNames[encoding]}
                <span className="block font-mono text-[0.9375rem] break-words whitespace-pre-wrap">{text}</span>
              </>
            ),
          }))}
        />
      )}
      <div className="space-y-2">
        {report.garbledRows > 0 && (
          <Check checked={options.repair} onChange={(repair) => set({ repair })} hint="Turns Ã© back into é. Only text that follows this exact pattern is changed.">
            Repair garbled letters in {plural(report.garbledRows, "row")}
          </Check>
        )}
        <Check checked={options.bom} onChange={(bom) => set({ bom })} hint="Adds an invisible marker (a UTF-8 byte order mark). Turn it off if another program shows ï»¿ before the first heading.">
          Help Excel read accented letters
        </Check>
        <FormulaCheck rows={report.formulaRows ? plural(report.formulaRows, "row") : null} exact={options.exact} onChange={(exact) => set({ exact })} />
      </div>
    </div>
  );
}

function Preview({ report, preview }: { report: EncodingReport; preview: EncodingPreview }) {
  if (!preview.samples.length)
    return <p>{report.accentRows ? "Every accented or non-English letter reads correctly, so none of them will change." : "This file has only plain English letters, so its text won’t change."}</p>;
  return (
    <div className="space-y-3">
      <p>
        {converted(report)
          ? "The first column of text shows what a program that expects UTF-8 displays. The second is what you’ll get."
          : "Each line shows the text before and after the repair."}
      </p>
      <TableFrame label="Text before and after">
        <table className="grid-table">
          <thead><tr><th>Line</th><th>Column</th><th>Before</th><th>After</th></tr></thead>
          <tbody>
            {preview.samples.map((s, i) => (
              <tr key={i}>
                <td>{formatCount(s.line)}</td>
                <td>{columnName(report.facts.columns, s.column)}</td>
                <td>{s.before === s.after ? <Visible text={s.before} /> : <del className="was"><Visible text={s.before} /></del>}</td>
                <td>
                  {s.before === s.after ? <span className="text-quiet">No change</span> : <ins className="now no-underline"><Visible text={s.after} /></ins>}
                  {s.lost && <span className="block font-sans text-care">The letter at � can’t be recovered.</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

const ui: ToolUi<EncodingReport, EncodingOptions, EncodingPreview> = {
  id: "encoding",
  sample,
  initialOptions: (_, previous) => previous ?? { repair: true, bom: true, exact: false },
  headline: (r) =>
    r.garbledRows
      ? `${formatCount(r.garbledRows)} of ${plural(r.facts.rows, "row")} ${r.garbledRows === 1 ? "has" : "have"} garbled text that can be repaired.`
      : r.lostRows
        ? `${formatCount(r.lostRows)} of ${plural(r.facts.rows, "row")} ${r.lostRows === 1 ? "has" : "have"} letters that were lost.`
        : converted(r)
          ? `This file is saved as ${encodingNames[r.facts.encoding]}, not UTF-8.`
          : `The text in all ${plural(r.facts.rows, "row")} reads correctly.`,
  findings: (r) => {
    const findings: Finding[] = [];
    if (r.garbledRows)
      findings.push({ tone: "problem", text: `Text in ${plural(r.garbledRows, "row")} was saved as UTF-8 but read as something else, which turns é into Ã©. The letters are still there and can be put right.` });
    if (r.lostRows)
      findings.push({ tone: "problem", text: `${plural(r.lostRows, "row")} ${r.lostRows === 1 ? "contains" : "contain"} �, starting at line ${formatCount(r.firstLostLine)}. An earlier program replaced the real letter, so no tool can recover it from this file. Go back to the original.` });
    if (converted(r))
      findings.push({
        tone: "problem",
        text: r.accentRows
          ? `Programs that expect UTF-8 show the wrong letters in ${plural(r.accentRows, "row")}. The download converts them.`
          : "The file will be converted to UTF-8.",
      });
    else if (!r.garbledRows && !r.lostRows)
      findings.push({
        tone: "ok",
        text: r.facts.hasBom || !r.accentRows
          ? "It’s valid UTF-8."
          : "It’s valid UTF-8, but it has no marker to say so. If Excel shows strange letters, the marker below fixes that.",
      });
    return findings;
  },
  Settings,
  Preview,
  blocked: () => null,
  outputRows: (r) => r.facts.rows,
  rowsNoun: "rows as UTF-8",
  next: () => ({ to: "zeros", text: "Opening this in Excel? Make a workbook that keeps ZIP codes and long IDs intact.", pass: "result" }),
};

export const EncodingTool = () => <ToolShell ui={ui} />;
