import Link from "next/link";
import { Example } from "@/components/ToolPage";
import { postMetadata, PostPage } from "@/components/PostPage";
import { postPath } from "@/config/posts";
import { toolPath } from "@/config/tools";

const slug = "excel-csv-one-column";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        Excel splits a CSV at the list separator set on your computer. If the file uses commas and your computer expects semicolons, or the
        other way around, Excel finds nothing to split and puts each row in column A.
      </p>
      <p>The data is all there. You only need to tell Excel which character separates the columns.</p>

      <h2>Fix the file you have open</h2>
      <ol>
        <li>Select column A.</li>
        <li>Go to <strong>Data</strong>, then <strong>Text to Columns</strong>.</li>
        <li>Choose <strong>Delimited</strong>, then <strong>Next</strong>.</li>
        <li>Tick the character you see between the values: comma, semicolon, or tab.</li>
        <li>In the last step, select each column of codes or IDs and mark it as <strong>Text</strong>.</li>
      </ol>
      <p>
        Step 5 matters. Without it, Excel <Link href={toolPath("zeros")}>removes leading zeros and shortens long numbers</Link> while it splits.
      </p>

      <h2>A cleaner way: import the file</h2>
      <p>
        In a blank workbook, go to <strong>Data</strong>, then <strong>From Text/CSV</strong>. The preview shows the columns before anything
        is loaded, and a <strong>Delimiter</strong> list lets you pick another character. This also handles line breaks inside a cell, which
        Text to Columns can’t, because by then the row has already been broken up.
      </p>

      <h2>Why commas and semicolons both exist</h2>
      <p>
        In much of Europe and South America, the comma is the decimal mark: a price is written 19,90. A comma can’t easily mean both “decimal”
        and “next column”, so Windows uses a semicolon as the list separator there, and Excel follows it when it opens and saves CSVs.
      </p>
      <p>
        So a colleague in Berlin and one in Boston can each choose “Save as CSV” and get different files. Both are called CSV:
      </p>
      <Example
        beforeLabel="Saved in the United States"
        before={"sku,name,price\n00412,Desk lamp,19.90"}
        afterLabel="Saved in Germany"
        after={"sku;name;price\n00412;Desk lamp;19,90"}
      />
      <p>
        Look at the price as well. If you only swap the semicolons for commas, 19,90 falls apart into two columns. That’s why find and replace
        is a poor fix.
      </p>

      <h2>Stop it from happening again</h2>
      <h3>Change the setting on your computer</h3>
      <p>
        On Windows, open the <strong>Region</strong> settings, choose <strong>Additional settings</strong>, and change the <strong>List
        separator</strong> on the Numbers tab. This applies to every program on the computer, so do it only if nearly all your files use the
        other character.
      </p>
      <h3>Add a hint to the file</h3>
      <p>
        Excel understands a first line that says <code>sep=,</code> or <code>sep=;</code>. It’s handy for a file that only ever goes to Excel. Other
        programs treat that line as data, so never add it to a file meant for an import.
      </p>
      <h3>Send a workbook</h3>
      <p>
        An XLSX file has real columns, so there’s no separator to get wrong. Our <Link href={toolPath("zeros")}>CSV to Excel tool</Link> works
        out if a file uses commas, semicolons, tabs, or pipes, and lets you change it if the guess is wrong.
      </p>

      <h2>If only some rows end up in one column</h2>
      <p>That’s a different problem. When most rows split correctly and a few don’t, check for these:</p>
      <ul>
        <li><strong>The whole row is in quotes.</strong> Some exports wrap a line in quotes a second time, so it counts as one value.</li>
        <li><strong>A quote never closes.</strong> Everything after it is read as one long value. <Link href={toolPath("columns")}>Find the exact line</Link>.</li>
        <li><strong>Two files were joined</strong> that used different separators. Go back to the separate files and <Link href={toolPath("merge")}>merge them by column name</Link>.</li>
      </ul>
      <p>If the columns are right but the letters aren’t, read <Link href={postPath("csv-utf-8-vs-csv-in-excel")}>which kind of CSV to choose in Excel</Link>.</p>
    </PostPage>
  );
}
