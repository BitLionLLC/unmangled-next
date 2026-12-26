"use client";

import { formatCount, plural } from "@/lib/format";
import type { BankOptions, BankPreview, BankReport } from "@/lib/tools/bank";
import { Choice, FormatChoice, TableFrame } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const sample = () =>
  new File(
    [
      `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20260331120000<LANGUAGE>ENG<FI><ORG>Example Bank<FID>0000</FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS>
<STMTRS><CURDEF>USD
<BANKACCTFROM><BANKID>000000000<ACCTID>0001236789<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260301<DTEND>20260331
<STMTTRN><TRNTYPE>DIRECTDEP<DTPOSTED>20260302120000[-5:EST]<TRNAMT>2150.00<FITID>202603020001<NAME>Harbor Goods payroll</STMTTRN>
<STMTTRN><TRNTYPE>POS<DTPOSTED>20260304120000[-5:EST]<TRNAMT>-64.18<FITID>202603040001<NAME>Corner Market<MEMO>Card purchase 03/03</STMTTRN>
<STMTTRN><TRNTYPE>CHECK<DTPOSTED>20260309120000[-5:EST]<TRNAMT>-900.00<FITID>202603090001<CHECKNUM>1042<NAME>Check 1042</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260316120000[-5:EST]<TRNAMT>-38.50<FITID>202603160001<NAME>Park &amp; Sons Garage</STMTTRN>
<STMTTRN><TRNTYPE>INT<DTPOSTED>20260331120000[-5:EST]<TRNAMT>0.42<FITID>202603310001<NAME>Interest</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>3412.77<DTASOF>20260331120000[-5:EST]</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>
`,
    ],
    "sample-checking.qfx",
  );

const money = (value: string) => value.replace(/^(-?)(\d+)/, (_, sign: string, digits: string) => sign + digits.replace(/\B(?=(\d{3})+$)/g, ","));

function Settings({ options, setOptions }: SettingsProps<BankReport, BankOptions, BankPreview>) {
  const set = (change: Partial<BankOptions>) => setOptions({ ...options, ...change });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <FormatChoice options={options} onChange={setOptions} many />
      <Choice
        legend="Amounts"
        value={options.amounts}
        onChange={(amounts) => set({ amounts: amounts as BankOptions["amounts"] })}
        options={[{ value: "one", label: "One column", hint: "Money that left the account is negative." }, { value: "two", label: "Separate columns for money in and money out" }]}
      />
      <Choice
        legend="Order"
        value={options.order}
        onChange={(order) => set({ order: order as BankOptions["order"] })}
        options={[{ value: "file", label: "As in the file" }, { value: "oldest", label: "Oldest first" }, { value: "newest", label: "Newest first" }]}
      />
      <Choice
        legend="Account numbers"
        value={options.account}
        onChange={(account) => set({ account: account as BankOptions["account"] })}
        options={[{ value: "last4", label: "Only the last four digits", hint: "Safer if you send the file to someone." }, { value: "full", label: "The whole number" }]}
      />
    </div>
  );
}

function Preview({ report, preview }: { report: BankReport; preview: BankPreview }) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-2 text-lg">Accounts</h3>
        <TableFrame label="Accounts">
          <table className="grid-table" data-testid="accounts">
            <thead><tr><th>Account</th><th>Transactions</th><th>Dates</th><th>Money in</th><th>Money out</th><th>Balance</th></tr></thead>
            <tbody>
              {report.accounts.map((a, i) => (
                <tr key={i}>
                  <td className="min-w-40 font-sans">{a.name}{a.currency && ` (${a.currency})`}</td>
                  <td className="text-right">{formatCount(a.transactions)}</td>
                  <td className="whitespace-nowrap">{a.first ? `${a.first} to ${a.last}` : ""}</td>
                  <td className="text-right">{a.moneyIn === null ? "Unknown" : money(a.moneyIn)}</td>
                  <td className="text-right">{a.moneyOut === null ? "Unknown" : money(a.moneyOut)}</td>
                  <td className="text-right">{money(a.balance)}{a.balance && a.balanceDate && <span className="block font-sans text-quiet">on {a.balanceDate}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </div>
      <div>
        <h3 className="mb-2 text-lg">Transactions</h3>
        <TableFrame label="Transactions">
          <table className="grid-table" data-testid="after">
            <thead><tr>{preview.header.map((name) => <th key={name}>{name}</th>)}</tr></thead>
            <tbody>
              {preview.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => {
                    const amount = /^(Amount|Money in|Money out)$/.test(preview.header[j]);
                    return <td key={j} className={amount ? "text-right" : preview.header[j] === "Description" || preview.header[j] === "Memo" ? "min-w-40 font-sans break-words" : "whitespace-nowrap"}>{amount ? money(cell) : cell}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
        {preview.total > preview.rows.length && <p className="mt-2 text-quiet">Shows the first {preview.rows.length} of {formatCount(preview.total)}.</p>}
      </div>
    </div>
  );
}

export const bankUi: ToolUi<BankReport, BankOptions, BankPreview> = {
  id: "bank",
  sample,
  reads: { name: "bank", hint: "Files ending in .ofx, .qfx, or .qbo.", accept: ".ofx,.qfx,.qbo,.txt,application/x-ofx,application/vnd.intu.qfx,application/vnd.intu.qbo,text/plain", paste: "Paste the whole file, from its first line", prompt: "Drop your bank file here", pastedAs: "pasted.ofx" },
  initialOptions: (_, previous) => previous ?? { amounts: "one", order: "file", account: "last4", format: "xlsx", exact: false },
  headline: (r) => `Found ${plural(r.transactions, "transaction")} in ${plural(r.accounts.length, "account")}${r.bank ? ` at ${r.bank}` : ""}.`,
  findings: (r) => {
    const findings: Finding[] = [];
    if (!r.complete) findings.push({ tone: "problem", text: "The file stops before its end, so transactions may be missing. Download it from your bank again." });
    if (r.badAmounts) findings.push({ tone: "problem", text: `${plural(r.badAmounts, "amount")} ${r.badAmounts === 1 ? "isn’t a number" : "aren’t numbers"}, so ${r.badAmounts === 1 ? "it’s" : "they’re"} copied as text and the totals can’t be worked out.` });
    if (r.badDates) findings.push({ tone: "problem", text: `${plural(r.badDates, "transaction")} ${r.badDates === 1 ? "has a date" : "have dates"} we can’t read. ${r.badDates === 1 ? "It’s" : "They’re"} copied as in the file.` });
    if (r.repeatedIds) findings.push({ tone: "care", text: `${plural(r.repeatedIds, "transaction")} ${r.repeatedIds === 1 ? "has" : "have"} the same ID as another one. Either the bank listed ${r.repeatedIds === 1 ? "it" : "them"} twice, or it reuses IDs. Nothing is removed.` });
    if (r.pending) findings.push({ tone: "care", text: `${plural(r.pending, "pending transaction")} will be left out, because the bank hasn’t booked ${r.pending === 1 ? "it" : "them"} yet.` });
    if (r.investments) findings.push({ tone: "care", text: `${plural(r.investments, "investment transaction")}, such as buying shares, will be left out. This tool reads bank and card transactions.` });
    if (r.complete && !r.badAmounts && !r.badDates) findings.unshift({ tone: "ok", text: "The file is complete, and every date and amount can be read." });
    return findings;
  },
  settingsTitle: "Choose the download",
  Settings,
  Preview,
  outputRows: (_, p) => p.total,
  rowsNoun: "transactions",
  next: () => ({ to: "template", text: "Importing these into other software? Rename and reorder the columns to match its template.", pass: "result", as: (options) => ({ ...options, format: "csv" }) }),
};

export const BankTool = () => <ToolShell ui={bankUi} />;
