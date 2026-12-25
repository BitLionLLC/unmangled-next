import Link from "next/link";
import { XmlTool } from "@/components/tool/XmlTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("xml");

export default function Page() {
  return (
    <ToolPage id="xml" tool={<XmlTool />}>
      <h2>The short answer</h2>
      <p>
        Find the element that repeats, such as <code>{"<product>"}</code> or <code>{"<order>"}</code>, and make each one a row. The
        elements and attributes inside it become the columns.
      </p>

      <h2>Why it happens</h2>
      <p>XML describes a tree, and Excel needs a grid. Opening the file directly often goes wrong for one of these reasons:</p>
      <ul>
        <li><strong>No table to find:</strong> the records sit several levels down, under headers and settings.</li>
        <li><strong>Two lists at once:</strong> Excel lays them side by side or repeats rows, so counts and sums are wrong.</li>
        <li><strong>Values in attributes:</strong> <code>{'<price currency="USD">'}</code> holds two values, and one is easily missed.</li>
        <li><strong>IDs turned into numbers:</strong> 00412 becomes 412.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel for Windows</h3>
      <ol>
        <li>Choose <strong>Data, Get Data, From File, From XML</strong>.</li>
        <li>In the Navigator, pick the table named after the repeating element, then choose <strong>Transform Data</strong>.</li>
        <li>Use the arrows in the column headings to open nested elements.</li>
        <li>Set ID columns to <strong>Text</strong>, then choose <strong>Close &amp; Load</strong>.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>
        <code>=IMPORTXML(url, &quot;//product/name&quot;)</code> reads one field at a time, but only from a public web address. It can’t open a file from your computer.
      </p>

      <h2>Example</h2>
      <p>The product repeats, so each one is a row. The two colors share a cell.</p>
      <Example
        before={'<catalog>\n  <product sku="00412">\n    <name>Desk lamp</name>\n    <color>Black</color>\n    <color>Brass</color>\n  </product>\n  <product sku="00087">\n    <name>Shelf &amp; bracket</name>\n  </product>\n</catalog>'}
        after={"sku    name             color\n00412  Desk lamp        Black; Brass\n00087  Shelf & bracket"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>One table holds one kind of record. If a file repeats both orders and customers, export it twice.</li>
        <li>Broken XML is refused, with the line where it breaks. Guessing which tag was meant could move values to the wrong record.</li>
        <li>Shortcuts defined inside the file itself (custom entities) aren’t supported.</li>
        <li>Text mixed with tags, as in a formatted description, loses the position of the tags.</li>
        <li>It doesn’t check the file against a schema (XSD).</li>
      </ul>
      <p>Working with JSON instead? <Link href={toolPath("jsontable")}>Turn nested JSON into a table</Link>.</p>
    </ToolPage>
  );
}
