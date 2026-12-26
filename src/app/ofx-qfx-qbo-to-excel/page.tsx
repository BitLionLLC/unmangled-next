import { BankTool } from "@/components/tool/BankTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";

export const metadata = toolMetadata("bank");

export default function Page() {
  return (
    <ToolPage id="bank" tool={<BankTool />}>
      <h2>The short answer</h2>
      <p>
        If your bank’s website also offers CSV or Excel, download that, because spreadsheets don’t open OFX, QFX, or QBO files as a table.
        If it doesn’t, convert the file: everything you need is inside it as plain text, between tags such as TRNAMT and DTPOSTED.
      </p>

      <h2>Why it happens</h2>
      <ul>
        <li><strong>Made for accounting software:</strong> these files are meant to go straight into Quicken or QuickBooks, not to be read by people.</li>
        <li><strong>Tags without an end:</strong> many banks still use the format from the 1990s, which looks like XML but leaves out closing tags. Excel’s XML import refuses it.</li>
        <li><strong>Compact dates:</strong> 20260304120000[-5:EST] is March 4, 2026, at noon in New York.</li>
        <li><strong>Old downloads:</strong> the bank may only keep a year online, and the QFX you saved back then is all that’s left.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Look for another choice in your bank’s export menu, such as “Spreadsheet”, “CSV”, or “Comma delimited”.</li>
        <li>If you have the accounting program, import the file there, open the account’s register, and export that to Excel.</li>
        <li>For a few lines, open the file in Notepad or TextEdit. Each transaction sits between &lt;STMTTRN&gt; tags.</li>
        <li>Copy the date from DTPOSTED (the first eight digits are year, month, and day), the amount from TRNAMT, and the payee from NAME.</li>
      </ol>

      <h2>Example</h2>
      <p>Two transactions from a checking account, one going out and one coming in.</p>
      <Example
        before={"<STMTTRN>\n<TRNTYPE>POS\n<DTPOSTED>20260304120000[-5:EST]\n<TRNAMT>-64.18\n<FITID>202603040001\n<NAME>Corner Market\n</STMTTRN>\n<STMTTRN>\n<TRNTYPE>DIRECTDEP\n<DTPOSTED>20260302120000[-5:EST]\n<TRNAMT>2150.00\n<FITID>202603020001\n<NAME>Harbor Goods payroll\n</STMTTRN>"}
        after={"Date,Description,Amount,Type\n2026-03-04,Corner Market,-64.18,Card purchase\n2026-03-02,Harbor Goods payroll,2150.00,Direct deposit"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It reads bank and credit card statements. Purchases and sales of shares in an investment file are counted and left out.</li>
        <li>It doesn’t read PDF statements, QIF files, or the MT940 and CAMT formats that European banks use.</li>
        <li>It doesn’t sort spending into categories, because the file has none.</li>
        <li>It can’t fetch anything from your bank or check that the bank’s list is complete. Compare the balance with your statement.</li>
      </ul>
    </ToolPage>
  );
}
