"use client";

import type { Reading } from "@/lib/edi/labels";
import { formatCount, plural } from "@/lib/format";
import { type EdiType, ediTypes, lineColumns } from "@/lib/edi/types";
import type { EdiOptions, EdiPreview, EdiReport } from "@/lib/tools/edi";
import { Check, FormatChoice, TableFrame } from "./parts";
import { type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const envelope = (group: string, documents: string[][]) => {
  const pad = (text: string, length: number) => text.padEnd(length);
  const lines = [
    `ISA*00*${pad("", 10)}*00*${pad("", 10)}*ZZ*${pad("HARBORGOODS", 15)}*ZZ*${pad("NORTHLIGHT", 15)}*260302*0915*U*00401*000000101*0*T*>`,
    `GS*${group}*HARBORGOODS*NORTHLIGHT*20260302*0915*1*X*004010`,
    ...documents.flatMap(([type, ...segments], i) => [`ST*${type}*000${i + 1}`, ...segments, `SE*${segments.length + 2}*000${i + 1}`]),
    `GE*${documents.length}*1`,
    "IEA*1*000000101",
  ];
  return `${lines.join("~\n")}~\n`;
};

const samples: Record<EdiType, () => File> = {
  "850": () =>
    new File(
      [
        envelope("PO", [
          [
            "850", "BEG*00*SA*PO-48213**20260302", "CUR*BY*USD", "REF*DP*112", "PER*BD*Mia Cole*TE*5550100", "FOB*CC", "ITD*01*3*2**10**30", "DTM*037*20260309", "DTM*038*20260313",
            "TD5**2*UPSN*U*Ground", "N1*ST*Harbor Goods Reno*92*0044", "N3*1200 Example Way", "N4*Reno*NV*89501*US", "N1*BT*Harbor Goods*92*0001", "N3*PO Box 100", "N4*Boston*MA*02134*US",
            "PO1*1*24*EA*9.95**UP*036000291452*VN*NL-412", "PID*F****Desk lamp, brass", "PO1*2*6*CA*54**UP*036000291469*VN*NL-087", "PID*F****Oak shelf, case of 2", "CTT*2*30", "AMT*TT*562.8",
          ],
        ]),
      ],
      "sample-order.edi",
    ),
  "855": () =>
    new File(
      [
        envelope("PR", [
          [
            "855", "BAK*00*AC*PO-48213*20260302*****20260303", "REF*VN*SO-9914", "N1*SE*Northlight Supply", "N1*ST*Harbor Goods Reno*92*0044",
            "PO1*1*24*EA*9.95**UP*036000291452*VN*NL-412", "PID*F****Desk lamp, brass", "ACK*IQ*20*EA*069*20260309", "ACK*IB*4*EA*069*20260320",
            "PO1*2*6*CA*54**UP*036000291469*VN*NL-087", "PID*F****Oak shelf, case of 2", "ACK*IA*6*CA*069*20260309",
            "PO1*3*12*EA*7.5**UP*036000291476*VN*NL-133", "PID*F****Brass hook", "ACK*IR*12*EA", "CTT*3*42",
          ],
        ]),
      ],
      "sample-reply.edi",
    ),
  "856": () =>
    new File(
      [
        envelope("SH", [
          [
            "856", "BSN*00*SH-20714*20260309*1540*0001", "HL*1**S*1", "TD1*CTN25*3****G*61*LB", "TD5**2*UPSN*U*Ground", "REF*BM*BL-55019", "DTM*011*20260309", "DTM*017*20260312",
            "N1*SF*Northlight Supply*91*PDX1", "N1*ST*Harbor Goods Reno*92*0044", "N3*1200 Example Way", "N4*Reno*NV*89501*US",
            "HL*2*1*O*1", "PRF*PO-48213***20260302",
            "HL*3*2*P*1", "MAN*GM*00100360002914520017", "HL*4*3*I*0", "LIN*1*UP*036000291452*VN*NL-412", "SN1*1*10*EA", "PID*F****Desk lamp, brass",
            "HL*5*2*P*1", "MAN*GM*00100360002914520024", "HL*6*5*I*0", "LIN*1*UP*036000291452*VN*NL-412", "SN1*1*10*EA", "PID*F****Desk lamp, brass",
            "HL*7*2*P*1", "MAN*GM*00100360002914520031", "HL*8*7*I*0", "LIN*2*UP*036000291469*VN*NL-087", "SN1*2*6*CA", "PID*F****Oak shelf, case of 2",
            "CTT*8*26",
          ],
        ]),
      ],
      "sample-ship-notice.edi",
    ),
  "997": () =>
    new File(
      [
        envelope("FA", [
          [
            "997", "AK1*IN*1042*004010", "AK2*810*0001", "AK5*A", "AK2*810*0002", "AK3*IT1*9**8", "AK4*3*355*7*EACH", "AK3*TDS*14**3", "AK5*R*5", "AK2*810*0003", "AK5*A", "AK9*P*3*3*2",
          ],
        ]),
      ],
      "sample-997.edi",
    ),
  "810": () =>
    new File(
      [
        envelope("IN", [
          [
            "810", "BIG*20260316*INV-7731*20260302*PO-48213***DI", "REF*IA*55120", "N1*RI*Northlight Supply", "N3*88 Sample Street", "N4*Portland*OR*97201*US", "N1*ST*Harbor Goods Reno*92*0044",
            "ITD*01*3*2**10**30", "IT1*1*24*EA*9.95**UP*036000291452*VN*NL-412", "PID*F****Desk lamp, brass", "IT1*2*6*CA*54**UP*036000291469*VN*NL-087", "PID*F****Oak shelf, case of 2",
            "TDS*61380", "TXI*ST*28.14", "SAC*C*D240***3250", "SAC*A*F800***2000", "CTT*2*30",
          ],
        ]),
      ],
      "sample-invoice.edi",
    ),
};

const money = (value: string) => value.replace(/^(-?)(\d+)/, (_, sign: string, digits: string) => sign + digits.replace(/\B(?=(\d{3})+$)/g, ","));

const Code = ({ reading }: { reading: Reading }) =>
  reading.known ? <>{reading.value}</> : <span className="rounded-xs bg-care-bg px-1 font-mono text-care" title="Shown as it is in the file">{reading.value}</span>;

function Settings({ report, options, setOptions }: SettingsProps<EdiReport, EdiOptions, EdiPreview>) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <FormatChoice options={options} onChange={setOptions} many />
      <Check checked={options.everything} onChange={(everything) => setOptions({ ...options, everything })} hint="Every line of the file in plain English, next to its original. Anything without a label here is only listed there and under “Other details”.">
        Add a table of all segments{report.unknownSegments.length > 0 && " (recommended for this file)"}
      </Check>
    </div>
  );
}

const cellStyle: Record<string, string> = {
  Description: "min-w-40 font-sans", "Other details": "min-w-48 font-sans break-words", Answer: "min-w-48 font-sans", "What’s wrong": "min-w-64 font-sans break-words",
};

function View({ type, report, options, preview, setOptions }: { type: EdiType; report: EdiReport; options: EdiOptions; preview: EdiPreview; setOptions(options: EdiOptions): void }) {
  const { document } = preview;
  const { what, one, line: noun, priced } = ediTypes[type];
  const columns = lineColumns(type, document.lines);
  return (
    <div className="space-y-6">
      {report.documents.length > 1 && (
        <label className="block">
          <span className="mb-1 block font-semibold">Show {type === "850" || type === "855" ? "order" : type === "856" ? "shipment" : type === "997" ? "acknowledgment" : "invoice"}</span>
          <select className="field max-w-full" value={options.document} onChange={(e) => setOptions({ ...options, document: Number(e.target.value) })}>
            {report.documents.map(({ number, lines }, i) => (
              <option key={i} value={i}>{number} ({plural(lines, type === "997" ? "document" : "line")}{report.mismatched.includes(i) && ", totals don’t agree"})</option>
            ))}
          </select>
        </label>
      )}
      <div>
        <h3 className="mb-2 text-lg break-words">{what} {document.number}</h3>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="facts">
          {document.facts.map((fact, i) => (
            <div key={i} className="min-w-0">
              <dt className="text-quiet">{fact.known ? fact.label : <span className="font-mono">{fact.label}</span>}</dt>
              <dd className="break-words"><Code reading={fact} /></dd>
            </div>
          ))}
        </dl>
      </div>
      {document.checks.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg">Do the totals agree?</h3>
          <TableFrame label="Checks of the totals">
            <table className="grid-table" data-testid="checks">
              <thead><tr><th scope="col">Check</th><th scope="col">File says</th><th scope="col">Adds up to</th><th scope="col">Result</th></tr></thead>
              <tbody>
                {document.checks.map((check) => (
                  <tr key={check.label}>
                    <td className="font-sans">{check.label}</td>
                    <td className="text-right">{money(check.stated)}</td>
                    <td className="text-right">{money(check.found)}</td>
                    <td className="font-sans">
                      <span className={check.agrees ? "now" : "rounded-xs bg-was-bg px-1 font-semibold text-was"}>{check.agrees ? "Agrees" : "Doesn’t agree"}</span>
                      {check.note && <span className="block text-quiet">Couldn’t include {check.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        </div>
      )}
      {document.parties.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg">Addresses</h3>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {document.parties.map((party, i) => (
              <li key={i} className="min-w-0 break-words">
                <span className="block text-quiet">{party.role}</span>
                {party.name && <strong className="block">{party.name}</strong>}
                {party.lines.map((line, j) => <span key={j} className="block">{line}</span>)}
                {party.id && <span className="block text-quiet">ID {party.id}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-2 text-lg">{type === "997" ? "Documents" : "Lines"} <span className="font-normal text-quiet">({formatCount(preview.totalLines)})</span></h3>
        {document.lines.length > 0 ? (
          <TableFrame label="Line items">
            <table className="grid-table" data-testid="lines">
              <thead>
                <tr>{columns.map(({ label }, i) => <th key={i} scope="col">{label}</th>)}</tr>
              </thead>
              <tbody>
                {document.lines.map((line, i) => (
                  <tr key={i}>
                    {columns.map(({ label, kind, of }) => (
                      <td key={label} className={cellStyle[label] ?? (kind === "number" || kind === "money" ? "text-right" : kind === "text" ? "font-sans" : "")}>{kind === "money" ? money(of(line)) : of(line)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        ) : <p>{type === "997" ? "This acknowledgment answers the group as a whole. It doesn’t list the documents in it." : `This ${one} has no ${noun}s.`}</p>}
        <p className="mt-2 text-quiet">{preview.totalLines > 50 && "Shows the first 50. "}{priced && "Amounts are worked out here, as quantity times unit price."}</p>
      </div>
      {document.adjustments.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg">Charges, allowances, and taxes</h3>
          <TableFrame label="Charges, allowances, and taxes">
            <table className="grid-table">
              <thead><tr><th scope="col">Kind</th><th scope="col">Reason</th><th scope="col">Amount</th></tr></thead>
              <tbody>
                {document.adjustments.map((a, i) => (
                  <tr key={i}><td className="font-sans">{a.kind}</td><td className="font-sans">{a.reason}</td><td className="text-right">{a.amount ? money(a.amount) : "Not given"}</td></tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        </div>
      )}
      <details>
        <summary className="w-fit py-1 font-semibold">Before and after: each segment and what it means</summary>
        <div className="mt-2">
          <TableFrame label="Segments and their meaning">
            <table className="grid-table" data-testid="segments">
              <thead><tr><th scope="col">In the file</th><th scope="col">In plain English</th></tr></thead>
              <tbody>
                {preview.segments.map((s, i) => (
                  <tr key={i}>
                    <td className="min-w-48 break-all">{s.raw}</td>
                    <td className="min-w-64 font-sans">
                      {s.name === null ? <span className="text-care">No label here for this segment, so it’s kept as it is.</span> : (
                        <>
                          <strong>{s.name}.</strong>{" "}
                          {s.readings.map((r, j) => <span key={j}>{j > 0 && ", "}{r.label}: <Code reading={r} /></span>)}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
          {preview.totalSegments > 60 && <p className="mt-2 text-quiet">Shows the first 60 of {formatCount(preview.totalSegments)}. The download has them all.</p>}
        </div>
      </details>
    </div>
  );
}

/** What the visitor may have a CSV of, to compare these lines with. */
const others: Record<EdiType, string | null> = { "850": "invoice", "855": "purchase order", "856": "purchase order", "810": "purchase order", "997": null };

const make = (type: EdiType): ToolUi<EdiReport, EdiOptions, EdiPreview> => {
  const { one, line } = ediTypes[type];
  const other = others[type];
  return {
    id: `edi${type}`,
    sample: samples[type],
    reads: { name: "EDI", article: "an", accept: ".edi,.x12,.txt,.dat,.850,.855,.856,.810,.997,text/plain", paste: "Paste the whole EDI file, starting with ISA", pastedAs: `pasted-${type}.edi` },
    initialOptions: (_, previous) => previous ?? { document: 0, everything: true, format: "xlsx", exact: false },
    headline: (r) =>
      type === "810" && r.mismatched.length
        ? r.documents.length === 1 ? "This invoice doesn’t add up." : `${formatCount(r.mismatched.length)} of ${plural(r.documents.length, "invoice")} ${r.mismatched.length === 1 ? "doesn’t" : "don’t"} add up.`
        : (r.verdict ?? `Found ${plural(r.documents.length, one)} with ${plural(r.lines, line)}.`),
    findings: (r) => [
      ...(r.mismatched.length
        ? [{ tone: "problem" as const, text: `${r.documents.length === 1 ? "The totals don’t" : `The totals in ${r.mismatched.slice(0, 5).map((i) => r.documents[i].number).join(", ")}${r.mismatched.length > 5 ? " and others" : ""} don’t`} match ${ediTypes[type].priced ? "the lines, charges, and taxes" : "what’s"} in the file. The preview shows both numbers.` }]
        : []),
      ...r.notes,
      ...r.problems.map((text) => ({ tone: "problem" as const, text })),
      ...(!r.problems.length ? [{ tone: "ok" as const, text: `The file is complete: every count and control number matches. It uses ${r.delimiters.join(", then ")}.` }] : []),
      ...(r.others.length ? [{ tone: "care" as const, text: `This file also holds documents that aren’t shown: ${r.others.map((o) => `${formatCount(o.count)} of type ${o.type}`).join(", ")}.` }] : []),
      ...(r.unknownSegments.length ? [{ tone: "care" as const, text: `There’s no plain-English label here for ${r.unknownSegments.join(", ")}. ${r.unknownSegments.length === 1 ? "It’s" : "They’re"} shown exactly as in the file.` }] : []),
      ...(r.unknownCodes ? [{ tone: "care" as const, text: `${plural(r.unknownCodes, "code")} ${r.unknownCodes === 1 ? "isn’t" : "aren’t"} on the list here, so you see the code itself, highlighted. Your trading partner’s guide says what it means.` }] : []),
    ],
    settingsTitle: "Choose the download",
    Settings,
    Preview: (props) => <View type={type} {...props} />,
    outputRows: (_, p) => p.rows,
    rowsNoun: type === "997" ? "documents" : "lines",
    next: () => other === null ? null : ({
      to: "compare",
      text: `Have a CSV of the ${other}? Compare it with these lines to find different quantities or prices.`,
      pass: "result",
      as: (options) => ({ ...options, format: "csv" }),
      file: 1,
    }),
  };
};

export const edi850Ui = make("850");
export const edi855Ui = make("855");
export const edi856Ui = make("856");
export const edi810Ui = make("810");
export const edi997Ui = make("997");
export const Edi850Tool = () => <ToolShell ui={edi850Ui} />;
export const Edi855Tool = () => <ToolShell ui={edi855Ui} />;
export const Edi856Tool = () => <ToolShell ui={edi856Ui} />;
export const Edi810Tool = () => <ToolShell ui={edi810Ui} />;
export const Edi997Tool = () => <ToolShell ui={edi997Ui} />;
