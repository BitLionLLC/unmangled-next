import Link from "next/link";
import { ColumnsTool } from "@/components/tool/ColumnsTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("columns");

export default function Page() {
  return (
    <ToolPage id="columns" tool={<ColumnsTool />}>
      <h2>The short answer</h2>
      <p>
        One of the rows has a comma, quote, or line break that isn’t wrapped in quotes, so your import tool counts more
        or fewer columns than the header has. Find the line, put quotes around that value, and the row will line up
        again.
      </p>

      <h2>Why it happens</h2>
      <p>
        A CSV row is split wherever a comma appears, unless the comma is inside double quotes. Programs that write CSVs
        by simply joining values together forget the quotes, and that causes most of these errors:
      </p>
      <ul>
        <li><strong>Too many columns:</strong> a value such as Lee, Sam has a comma and no quotes.</li>
        <li><strong>Too few columns:</strong> the row was cut off, or a line break inside a value split it in two.</li>
        <li><strong>A missing closing quote:</strong> everything up to the next quote becomes one giant cell. Rows vanish, and the error points to a line far from the real mistake.</li>
        <li><strong>Quotes inside a value:</strong> a quote mark within quotes has to be written twice, as in <code>&quot;5&quot;&quot; pipe&quot;</code>.</li>
        <li><strong>Mixed separators:</strong> part of the file was made on a computer that uses semicolons.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In a text editor</h3>
      <ol>
        <li>Make a copy of the file, and open the copy in an editor that shows line numbers.</li>
        <li>Go to the line in the error message. If it looks fine, check the lines above it for a quote that never closes.</li>
        <li>Put double quotes around any value that contains a comma, a quote, or a line break.</li>
        <li>Double any quote mark inside those values.</li>
      </ol>
      <h3>In Excel or Google Sheets</h3>
      <ol>
        <li>Open a copy of the file and look for values to the right of the last heading. Those rows have too many columns.</li>
        <li>Filter the last column for blanks to find rows with too few.</li>
        <li>Move the values back under the right headings, then save as CSV. The program adds the quotes for you.</li>
      </ol>
      <p>
        Opening a CSV this way can also <Link href={toolPath("zeros")}>remove leading zeros and change long numbers</Link>,
        so check your ID columns before you save.
      </p>

      <h2>Example</h2>
      <p>Line 3 has a comma in the name. Line 4 has a quote that never closes, which would swallow the rows after it.</p>
      <Example
        before={'id,name,city\n1,Ada Park,Boston\n2,Lee, Sam,Denver\n3,"Ivo Brandt,Miami\n4,Mia Cole,Austin'}
        after={'id,name,city\n1,Ada Park,Boston\n2,"Lee, Sam",Denver\n3,Ivo Brandt,Miami\n4,Mia Cole,Austin'}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t know which value is missing from a short row. It adds empty cells at the end, or sets the row aside, and you choose which.</li>
        <li>It can’t always tell which column has the stray comma. It suggests one only when the rest of the data makes it clear.</li>
        <li>It rejoins a broken row only when the first column has a clear pattern, such as a number or date. Otherwise the two halves are reported as short rows.</li>
        <li>If the last column was cut by a line break, the first half looks complete, so only the leftover piece is reported.</li>
        <li>It checks the shape of the file, not the facts in it. A wrong price with the right number of columns passes.</li>
      </ul>
    </ToolPage>
  );
}
