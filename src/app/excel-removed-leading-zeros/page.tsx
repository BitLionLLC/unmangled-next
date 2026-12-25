import Link from "next/link";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { ZerosTool } from "@/components/tool/ZerosTool";
import { limits } from "@/config/site";
import { toolPath } from "@/config/tools";
import { formatCount } from "@/lib/format";

export const metadata = toolMetadata("zeros");

export default function Page() {
  return (
    <ToolPage id="zeros" tool={<ZerosTool />}>
      <h2>The short answer</h2>
      <p>
        Go back to the original CSV and bring it into Excel with the ID columns set to text, so 02134 stays 02134. If the
        file was already saved from Excel after the change, the missing digits are gone from it, and you need to export
        the CSV again from where it came from.
      </p>

      <h2>Why it happens</h2>
      <p>
        A CSV holds only characters. It can’t say whether 02134 is a number or a ZIP code, so Excel guesses when it opens
        the file. The guess causes four kinds of damage:
      </p>
      <ul>
        <li><strong>Leading zeros:</strong> 02134 becomes 2134, because a number doesn’t need them.</li>
        <li><strong>Long numbers:</strong> Excel keeps 15 digits. In a 20-digit order number, the last five turn into zeros.</li>
        <li><strong>Codes with an E:</strong> the SKU 1E5 is read as scientific notation and becomes 1.00E+05.</li>
        <li><strong>Date lookalikes:</strong> the size 3-4 or the code MAR1 turns into a date.</li>
      </ul>
      <p>The CSV itself is fine until someone saves it from Excel. After that, the changed values are the only ones in the file.</p>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Open a blank workbook. Don’t double-click the CSV.</li>
        <li>Go to <strong>Data</strong>, then <strong>From Text/CSV</strong>, and choose the file.</li>
        <li>Choose <strong>Transform Data</strong> (<strong>Edit</strong> in some versions) to open the query editor.</li>
        <li>Select each ID column. On the <strong>Home</strong> tab, set <strong>Data Type</strong> to <strong>Text</strong>, and choose <strong>Replace Current</strong> if asked.</li>
        <li>Choose <strong>Close &amp; Load</strong>.</li>
      </ol>
      <p>
        Excel for Microsoft 365 and Excel 2024 also let you turn some of these conversions off. On Windows, look in{" "}
        <strong>File, Options, Data, Automatic Data Conversion</strong>. The setting applies only to your computer, so
        the next person to open the CSV can still damage it.
      </p>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Open a sheet and go to <strong>File</strong>, then <strong>Import</strong>, and upload the CSV.</li>
        <li>Clear the box labeled <strong>Convert text to numbers, dates, and formulas</strong>.</li>
        <li>Choose <strong>Import data</strong>.</li>
      </ol>
      <p>
        Changing a column to text after the file is open doesn’t help. By then the zeros have already been removed.
      </p>

      <h2>Example</h2>
      <p>The same two rows, opened directly in Excel and converted with this tool.</p>
      <Example
        beforeLabel="CSV opened directly in Excel"
        before={"zip   order_id               size\n2134  1.23457E+19            4-Mar\n501   1.23457E+19            6-May"}
        afterLabel="Workbook from this tool"
        after={"zip    order_id              size\n02134  12345678901234567890  3-4\n00501  12345678901234567891  5-6"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t recover digits that are missing from the file. It tells you when it finds values like 1.23457E+14.</li>
        <li>
          Zeros that were removed earlier leave no trace, so 2134 looks like any other number. Check a ZIP code you know
          before you trust the file.
        </li>
        <li>
          Workbooks stop at {formatCount(limits.xlsxCells)} cells and {formatCount(limits.excelDataRows)} rows. Above
          that, <Link href={toolPath("split")}>split the CSV first</Link>.
        </li>
        <li>If you save the finished workbook as CSV and open that CSV in Excel, the same damage happens again. Share the XLSX.</li>
        <li>Excel may show a small green triangle beside numbers stored as text. It’s a hint, not an error.</li>
      </ul>
    </ToolPage>
  );
}
