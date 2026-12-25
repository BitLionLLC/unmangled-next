import Link from "next/link";
import { JsonTableTool } from "@/components/tool/JsonTableTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("jsontable");

export default function Page() {
  return (
    <ToolPage id="jsontable" tool={<JsonTableTool />}>
      <h2>The short answer</h2>
      <p>
        Turn each nested value into a column, so <code>customer.city</code> gets its own heading. For lists inside a record,
        decide first: one row for each item, a separate sheet, or everything in one cell.
      </p>

      <h2>Why it happens</h2>
      <p>
        A spreadsheet has rows and columns, and nothing inside them. JSON can hold a list of orders, each with its own list of items,
        each with its own discounts. There’s no single right way to flatten that, so converters pick one for you:
      </p>
      <ul>
        <li>Some write <code>[object Object]</code> or raw JSON into a cell.</li>
        <li>Some make columns such as <code>items.0.sku</code> and <code>items.1.sku</code>, which can’t be filtered or summed.</li>
        <li>Some repeat the order for each item without saying so, and the order totals then add up to too much.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel for Windows</h3>
      <ol>
        <li>Choose <strong>Data, Get Data, From File, From JSON</strong>.</li>
        <li>In Power Query, choose <strong>To Table</strong>, then the arrows in the column heading to pick the nested fields.</li>
        <li>For a list, the same arrows offer <strong>Expand to New Rows</strong>. Every other column is repeated.</li>
        <li>Set ID columns to <strong>Text</strong> before you load, or long numbers lose digits.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>Sheets has no JSON import. Convert the file to CSV first, or write a script in Apps Script.</p>

      <h2>Example</h2>
      <p>One order with two items, using one row for each item:</p>
      <Example
        before={'[{\n  "id": "1001",\n  "customer": {"city": "Boston"},\n  "items": [\n    {"sku": "00412", "qty": 2},\n    {"sku": "00087", "qty": 1}\n  ]\n}]'}
        after={"id    customer.city  items.sku  items.qty\n1001  Boston         00412      2\n1001  Boston         00087      1"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>With one row for each item, the record’s own values repeat. Don’t sum an order total in that layout; use separate tables instead.</li>
        <li>Only one list at a time can become rows. The others stay in one cell, or get their own tables.</li>
        <li>An empty list and a missing one look the same in a table: both are blank.</li>
        <li>Broken JSON is refused, not guessed at. <Link href={toolPath("json")}>Fix it first</Link>.</li>
        <li>Files over 100 MB, and workbooks over 4 million cells, are too big for the browser’s memory.</li>
      </ul>
    </ToolPage>
  );
}
