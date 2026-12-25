import Link from "next/link";
import { CompareTool } from "@/components/tool/CompareTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("compare");

export default function Page() {
  return (
    <ToolPage id="compare" tool={<CompareTool />}>
      <h2>The short answer</h2>
      <p>
        Match the rows by something that never changes, such as an ID or SKU, and then compare the values in each pair.
        Comparing line by line fails as soon as one row is added or the file is sorted another way.
      </p>

      <h2>Why it happens</h2>
      <p>Two exports of the same list almost never line up, even when little has changed:</p>
      <ul>
        <li><strong>Sorted differently:</strong> a text comparison marks every line as changed.</li>
        <li><strong>One row added near the top:</strong> everything below it moves down a line.</li>
        <li><strong>Columns moved:</strong> the values are the same, but no line matches.</li>
        <li><strong>Changes you can’t see:</strong> a trailing space, or a value saved by a spreadsheet as 412 instead of 00412.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Put both files in one workbook, on sheets named Old and New, with the ID in column A.</li>
        <li>On the New sheet, add a column with <code>=COUNTIF(Old!A:A, A2)</code>. A 0 means the row was added.</li>
        <li>Do the same on the Old sheet, pointing at New. A 0 there means the row was removed.</li>
        <li>For a value in column C, use <code>=XLOOKUP(A2, Old!A:A, Old!C:C)=C2</code>. FALSE means it changed. Repeat this for every column.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>The same formulas work once both files are sheets in one spreadsheet. Import them without converting text to numbers, or IDs with leading zeros may not match.</p>

      <h2>Example</h2>
      <p>The new file has another order, one new price, one new product, and one product missing.</p>
      <Example
        beforeLabel="Old, then new"
        afterLabel="What changed"
        before={"sku,name,price\n00412,Desk lamp,19.90\n00087,Oak shelf,45.00\n10031,Mirror,60.00\n\nsku,name,price\n00087,Oak shelf,45.00\n10044,Coat rack,38.00\n00412,Desk lamp,21.90"}
        after={"Changed: 00412, price, 19.90 → 21.90\nAdded:   10044, Coat rack, 38.00\nRemoved: 10031, Mirror, 60.00"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It needs a column, or a set of columns, that identifies each row in both files. If a key is blank or repeated, those rows are listed separately instead of guessed at.</li>
        <li>If an ID itself changed, the row shows up as one removed and one added.</li>
        <li>Values are compared as text. 10 and 10.0 count as different, and so do 2026-04-03 and 3 April 2026.</li>
        <li>Columns that only one file has are named but not compared.</li>
        <li>It holds both files in memory, so very large pairs may be refused. <Link href={toolPath("split")}>Splitting them</Link> helps only if both are sorted the same way.</li>
      </ul>
    </ToolPage>
  );
}
