import Link from "next/link";
import { SplitTool } from "@/components/tool/SplitTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { limits } from "@/config/site";
import { toolPath } from "@/config/tools";
import { formatCount } from "@/lib/format";

export const metadata = toolMetadata("split");

export default function Page() {
  return (
    <ToolPage id="split" tool={<SplitTool />}>
      <h2>The short answer</h2>
      <p>
        Split the file into smaller CSVs that each start with the same header row, then open or import them one at a
        time. The tool above does this on your device and never cuts a row in half, even when a cell contains line
        breaks.
      </p>

      <h2>Why it happens</h2>
      <p>
        An Excel worksheet holds 1,048,576 rows and 16,384 columns. When a CSV has more rows than that, Excel loads what
        fits and warns that the data set is too large for the grid. If you save over the file at that point, the rows
        that didn’t load are gone.
      </p>
      <p>
        Google Sheets has its own ceiling: up to 20 million cells, or 100 MB for a file converted to Sheets. That counts
        cells, not rows, so a wide file gets there sooner. Many import screens in other programs set lower limits still,
        by rows or by megabytes.
      </p>

      <h2>How to fix it by hand</h2>
      <h3>In Excel for Windows</h3>
      <ol>
        <li>Open a blank workbook. Don’t double-click the CSV.</li>
        <li>Go to <strong>Data</strong>, then <strong>From Text/CSV</strong>, and choose the file.</li>
        <li>Choose the arrow next to <strong>Load</strong>, then <strong>Load To</strong>, then <strong>PivotTable Report</strong>.</li>
      </ol>
      <p>This lets you summarize every row without putting them all on a sheet. It doesn’t give you smaller files.</p>
      <h3>On a Mac or Linux, in Terminal</h3>
      <p>
        <code>split -l 50000 big.csv part-</code> cuts a file every 50,000 lines. Only the first piece gets the header,
        and a row with a line break inside quotes can be cut in two, so check the edges of each piece.
      </p>
      <h3>In Google Sheets</h3>
      <p>Sheets can’t open a file over its limit, so the file has to be split before you import it.</p>

      <h2>Example</h2>
      <p>Splitting three orders at two rows per file. The second file gets its own copy of the header.</p>
      <Example
        beforeLabel="orders.csv"
        before={'id,item,qty\n1,Desk lamp,4\n2,"Shelf, oak",2\n3,Hook,12'}
        afterLabel="orders-part-1.csv and orders-part-2.csv"
        after={'id,item,qty\n1,Desk lamp,4\n2,"Shelf, oak",2\n\nid,item,qty\n3,Hook,12'}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It makes at most {formatCount(limits.splitFiles)} files at a time.</li>
        <li>The new files are always UTF-8. If yours used another encoding, the summary says so.</li>
        <li>It treats the first row as the header. If your file has no header, the first row of data is repeated.</li>
        <li>
          It copies broken rows as they are. If the check finds some,{" "}
          <Link href={toolPath("columns")}>repair the rows first</Link>.
        </li>
        <li>The finished files are held by your browser until you save them, so you need enough free disk space for a second copy.</li>
      </ul>
    </ToolPage>
  );
}
