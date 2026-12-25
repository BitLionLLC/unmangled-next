import Link from "next/link";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { postPath } from "@/config/posts";
import { toolPath } from "@/config/tools";

const slug = "stop-excel-changing-text-to-dates";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        Format the cells as <strong>Text</strong> before the values go in. For a CSV, that means importing it through the{" "}
        <strong>Data</strong> tab instead of opening it. Changing the format afterward doesn’t bring the original text back, because Excel has
        already replaced it with a date.
      </p>

      <h2>What Excel takes for a date</h2>
      <p>More than you’d expect. These are all ordinary codes or sizes:</p>
      <Facts
        label="Values that Excel turns into dates"
        head={["You have", "It means", "Excel shows"]}
        rows={[
          [<code key="a">3-4</code>, "A children’s size, or a score", <code key="b">4-Mar</code>],
          [<code key="a">10/12</code>, "A fraction, or a pack size", <code key="b">12-Oct</code>],
          [<code key="a">MAR1</code>, "A product or location code", <code key="b">1-Mar</code>],
          [<code key="a">DEC2</code>, "A gene name", <code key="b">2-Dec</code>],
        ]}
      />
      <p>
        The results depend on your computer’s region. With day-first settings, 3-4 becomes 3 April. Scientists had so much trouble with this that
        the group that names human genes renamed several of them in 2020. SEPT1, for example, is now SEPTIN1.
      </p>

      <h2>When you type or paste</h2>
      <ol>
        <li>Select the empty cells or the whole column.</li>
        <li>On the <strong>Home</strong> tab, change <strong>General</strong> to <strong>Text</strong>.</li>
        <li>Type the values. To paste, use <strong>Paste Special</strong> and choose the text option, so that the format you just set isn’t replaced.</li>
      </ol>
      <p>For a single cell, type an apostrophe first, as in <code>&apos;3-4</code>. Excel hides the apostrophe and keeps the text.</p>

      <h2>When you open a CSV</h2>
      <p>
        Double-clicking gives you no chance to set a format. Start with a blank workbook, use <strong>Data</strong>, then <strong>From
        Text/CSV</strong>, choose <strong>Transform Data</strong>, and set the column to <strong>Text</strong>. There are full steps
        in <Link href={postPath("open-csv-in-excel-without-changing-data")}>how to open a CSV without changing your data</Link>.
      </p>

      <h2>The setting that turns it off, mostly</h2>
      <p>
        Excel for Microsoft 365 and Excel 2024 have an option for dates. On Windows, go to <strong>File, Options, Data</strong> and look for{" "}
        <strong>Automatic Data Conversion</strong>. On a Mac, it’s in Excel’s preferences under <strong>Edit</strong>. Clear the box about converting letters
        and numbers to a date.
      </p>
      <p>
        Read the wording closely, though. It covers letters and numbers that run together, such as <code>MAR1</code>. According
        to <a href="https://support.microsoft.com/en-us/excel/data-import-and-analysis-options-in-excel" rel="noopener noreferrer">Microsoft</a>, values with a space or a
        dash can still be treated as dates. So don’t count on it for sizes such as <code>3-4</code>. Use the Text format for those.
      </p>

      <h2>Getting the original values back</h2>
      <p>If you just opened the file, close it without saving. The CSV still has the right values.</p>
      <p>
        If it was saved, the cell now holds a full date with a year, and Excel only shows part of it. Setting it to Text gives you a number such
        as 46085, which is how Excel counts days. You have two options:
      </p>
      <ul>
        <li><strong>Go back to the source.</strong> Export the file again. This is the only way to be sure.</li>
        <li>
          <strong>Rebuild the text with a formula.</strong> If every damaged value in the column had the same form, <code>=TEXT(A2, &quot;m-d&quot;)</code> turns
          4-Mar back into 3-4. It can’t tell 3-4 from 3/4 or MAR4, because all three became the same date.
        </li>
      </ul>

      <h2>When the values really are dates</h2>
      <p>
        Then the worry is the opposite: some rows are read as dates and others stay text, or day and month trade places. That calls for{" "}
        <Link href={toolPath("dates")}>putting every date into one format</Link>, preferably with the year first.
      </p>
    </PostPage>
  );
}
