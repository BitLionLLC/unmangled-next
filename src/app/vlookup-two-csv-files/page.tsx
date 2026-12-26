import Link from "next/link";
import { LookupTool } from "@/components/tool/LookupTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("lookup");

export default function Page() {
  return (
    <ToolPage id="lookup" tool={<LookupTool />}>
      <h2>The short answer</h2>
      <p>
        Pick the column both files share, such as a SKU, and copy the values you need from the row with the same SKU.
        Check for IDs that appear twice or not at all first, because those are what make a lookup go wrong without a warning.
      </p>

      <h2>Why it happens</h2>
      <p>One system knows the orders and another knows the prices, so no export has everything. Joining them is hard for a few reasons:</p>
      <ul>
        <li><strong>IDs that look the same but aren’t:</strong> 00412 and 412, or a space nobody sees after the last letter.</li>
        <li><strong>The same ID on several rows:</strong> a formula quietly takes the first and never mentions the others.</li>
        <li><strong>A range that moved:</strong> copy a formula down without locking the range, and the lower rows search in the wrong place.</li>
        <li><strong>Approximate matching:</strong> leave out the last part of VLOOKUP, and it returns a neighbor when the exact ID is missing.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Import both files through the Data tab with the ID column set to Text, on sheets named Orders and Prices.</li>
        <li>With the ID in column A of both, enter <code>=XLOOKUP(A2, Prices!A:A, Prices!C:C, &quot;missing&quot;)</code> next to the first order.</li>
        <li>In an older Excel, use <code>=VLOOKUP(A2, Prices!A:C, 3, FALSE)</code>. The FALSE matters.</li>
        <li>Fill the formula down, then filter for “missing”.</li>
        <li>On the Prices sheet, <code>=COUNTIF(A:A, A2)</code> shows any ID that is listed more than once.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>Both formulas work there too. Untick the option that converts text while importing, so the IDs keep their zeros.</p>

      <h2>Example</h2>
      <p>The price list has another order and one product nobody bought. Order 1003 has no price.</p>
      <Example
        beforeLabel="Orders, then prices"
        afterLabel="Orders with prices"
        before={"order,sku,qty\n1001,00412,3\n1002,00087,1\n1003,20077,2\n\nsku,name,price\n00087,Oak shelf,45.00\n00412,Desk lamp,19.90\n10031,Mirror,60.00"}
        after={"order,sku,qty,price\n1001,00412,3,19.90\n1002,00087,1,45.00\n1003,20077,2,"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It matches whole values. “Jon Smith” and “John Smith” stay two people.</li>
        <li>It takes two files at a time. For a third, open the result here again as the main file.</li>
        <li>It can’t look up a range, such as a shipping rate for anything between 5 and 10 kg.</li>
        <li>Rows that only the second file has are counted, not added. To put lists under each other, <Link href={toolPath("merge")}>merge them</Link>.</li>
        <li>The second file is kept in memory, so it has a size limit. The main file can be much larger.</li>
      </ul>
    </ToolPage>
  );
}
