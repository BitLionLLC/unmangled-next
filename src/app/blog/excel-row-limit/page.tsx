import Link from "next/link";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { postPath } from "@/config/posts";
import { toolPath } from "@/config/tools";

const slug = "excel-row-limit";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        An Excel sheet holds 1,048,576 rows and 16,384 columns. If you open a CSV with more rows, Excel loads the first 1,048,576, warns you
        once, and leaves out the rest. If you then save over the file, the rows that weren’t loaded are gone.
      </p>

      <h2>The limits side by side</h2>
      <Facts
        label="Spreadsheet limits"
        head={["Program", "Rows", "Columns", "Other limits"]}
        rows={[
          ["Excel, XLSX file", "1,048,576", "16,384", "32,767 characters in a cell, and 15 digits in a number"],
          ["Excel, old XLS file", "65,536", "256", "Saving a longer sheet as XLS cuts it off"],
          ["Google Sheets", "Depends on columns", "Depends on rows", "20 million cells, or 100 MB for a converted file"],
          ["A CSV file", "No limit", "No limit", "Only the program that opens it has one"],
        ]}
      />
      <p>
        The current limits come from <a href="https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3" rel="noopener noreferrer">Microsoft’s list of Excel limits</a> and{" "}
        <a href="https://support.google.com/drive/answer/37603" rel="noopener noreferrer">Google’s list for Drive</a>. For Sheets, multiply rows by
        columns. A file with 40 columns reaches 20 million cells at 500,000 rows.
      </p>

      <h2>How to tell if rows are missing</h2>
      <p>Press <strong>Ctrl + End</strong> to jump to the last used cell. If you land on row 1,048,576 exactly, assume that the file goes on.</p>
      <p>To count the lines in the file itself, without opening it:</p>
      <ul>
        <li><strong>Mac or Linux:</strong> <code>wc -l big.csv</code></li>
        <li><strong>Windows PowerShell:</strong> <code>(Get-Content big.csv | Measure-Object -Line).Lines</code></li>
      </ul>
      <p>
        Lines and rows aren’t always equal. A line break inside a quoted cell adds a line but not a row, and PowerShell’s count leaves out empty
        lines. For an exact count, use a program that reads CSVs.
      </p>

      <h2>Four ways to work with a bigger file</h2>
      <h3>1. Remove what you don’t need</h3>
      <p>
        Exports often hold years of history or the same rows twice. Choose a shorter period in the system that made the file, or{" "}
        <Link href={toolPath("duplicates")}>remove the duplicate rows</Link> first.
      </p>
      <h3>2. Split it into smaller files</h3>
      <p>
        This suits imports, uploads with a size limit, and work shared between people. Every piece needs the header, and no piece should end in the
        middle of a row. Our <Link href={toolPath("split")}>CSV splitter</Link> takes care of both.
      </p>
      <h3>3. Summarize it without loading the rows</h3>
      <p>
        In Excel for Windows, use <strong>Data</strong>, then <strong>From Text/CSV</strong>, and choose <strong>Load To</strong> and <strong>PivotTable Report</strong>.
        The totals cover every row, though the rows never appear on a sheet.
      </p>
      <h3>4. Use a database or a script</h3>
      <p>
        If you get a file like this every week, a spreadsheet isn’t the right home for it. SQLite is free, needs no server, and can read a CSV
        with its <code>.import</code> command. In Python, pandas can read a big file in parts with <code>chunksize</code>.
      </p>

      <h2>Two traps</h2>
      <ul>
        <li>
          <strong>More memory doesn’t help.</strong> The row limit is part of Excel’s file format. The 64-bit version can handle bigger workbooks, but not
          longer sheets.
        </li>
        <li>
          <strong>Splitting in a text editor breaks rows.</strong> Cutting at a line looks safe until a cell has a line break inside it. Afterward,
          one file ends with half a row and the next begins with the other half. <Link href={toolPath("columns")}>Check for broken rows</Link> if a file was cut that way.
        </li>
      </ul>
      <p>
        Once the file is small enough, open it carefully. Excel can still{" "}
        <Link href={postPath("open-csv-in-excel-without-changing-data")}>change your IDs and dates</Link> on the way in.
      </p>
    </PostPage>
  );
}
