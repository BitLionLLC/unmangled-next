import Link from "next/link";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { postPath } from "@/config/posts";
import { toolPath } from "@/config/tools";

const slug = "open-csv-in-excel-without-changing-data";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        Don’t double-click the file. Open a blank workbook, go to <strong>Data</strong>, then <strong>From Text/CSV</strong>, and set
        every column that holds a code, an ID, or a phone number to <strong>Text</strong> before you load it.
      </p>
      <p>
        That one habit prevents most of the damage. The rest of this page explains what Excel changes, three ways to avoid it, and
        the step where careful people still lose data: saving.
      </p>

      <h2>What a double-click changes</h2>
      <p>
        A CSV is plain text. It has no way to say “this is a ZIP code” or “this is a date”, so Excel looks at each value and guesses.
        Nobody asks you, and nothing on the screen is marked as changed.
      </p>
      <Facts
        label="What Excel changes when it opens a CSV"
        head={["In the file", "In Excel", "Why"]}
        rows={[
          [<code key="a">02134</code>, <code key="b">2134</code>, "Read as a number, which doesn’t need the zero"],
          [<code key="a">12345678901234567890</code>, <code key="b">1.23457E+19</code>, "Numbers keep 15 digits, and the rest become zeros"],
          [<code key="a">1E5</code>, <code key="b">1.00E+05</code>, "Looks like scientific notation"],
          [<code key="a">3-4</code>, <code key="b">4-Mar</code>, "Looks like a date"],
          [<code key="a">José</code>, <code key="b">JosÃ©</code>, "UTF-8 text was read with an older encoding"],
        ]}
      />
      <p>
        Nothing is wrong with the CSV at this point. The changes exist only in the open workbook. They become permanent when you save.
      </p>

      <h2>Way 1: import it with every ID column set to text</h2>
      <ol>
        <li>Open a blank workbook in Excel.</li>
        <li>Go to <strong>Data</strong>, then <strong>From Text/CSV</strong>, and choose your file.</li>
        <li>Look at the preview. If letters are garbled, change <strong>File Origin</strong> to “65001: Unicode (UTF-8)”.</li>
        <li>Choose <strong>Transform Data</strong>, not <strong>Load</strong>.</li>
        <li>Select each column of codes and set <strong>Data Type</strong> to <strong>Text</strong>. If Excel asks, choose <strong>Replace Current</strong>, so that the text comes from the file and not from the number it was already turned into.</li>
        <li>Choose <strong>Close &amp; Load</strong>.</li>
      </ol>
      <p>If you don’t plan to do any math, set all the columns to text. You can turn a price into a number later. You can’t turn a rounded ID back.</p>

      <h2>Way 2: turn the guessing off</h2>
      <p>
        Excel for Microsoft 365 and Excel 2024 have settings for this. On Windows, they’re under <strong>File, Options, Data, Automatic
        Data Conversion</strong>. On a Mac, look in Excel’s preferences under <strong>Edit</strong>. You can stop Excel from removing leading
        zeros, cutting numbers at 15 digits, and reading an E as scientific notation.
      </p>
      <p>
        There are two catches. The settings belong to your computer, so a coworker who opens the same file still gets the old behavior. And{" "}
        <Link href={postPath("stop-excel-changing-text-to-dates")}>the date setting doesn’t cover every kind of value</Link>.
      </p>

      <h2>Way 3: give people a workbook instead</h2>
      <p>
        If the file is for someone else, don’t send a CSV and a list of instructions. An XLSX file does record what each cell is, so a ZIP
        code stored as text stays that way for everyone who double-clicks it. You can make one with the steps above, or{" "}
        <Link href={toolPath("zeros")}>convert the CSV to a workbook here</Link>.
      </p>

      <h2>Save without undoing your work</h2>
      <ul>
        <li><strong>Keep the original.</strong> Save under a new name, so there’s always an untouched copy to go back to.</li>
        <li><strong>Choose CSV UTF-8</strong> if the file has accents or other alphabets. <Link href={postPath("csv-utf-8-vs-csv-in-excel")}>The plain CSV option can lose letters</Link>.</li>
        <li><strong>Don’t check the new CSV in Excel.</strong> Double-clicking it starts the guessing again, and it will look broken even when it’s fine. Use a text editor, such as Notepad or TextEdit.</li>
      </ul>

      <h2>How to tell if a file was already damaged</h2>
      <p>Open it in a text editor and look for these signs:</p>
      <ul>
        <li>values such as <code>1.23457E+19</code></li>
        <li>long numbers that all end in several zeros</li>
        <li>ZIP codes with four digits, or product codes of different lengths</li>
        <li><code>4-Mar</code> in a column of sizes</li>
      </ul>
      <p>If you find them, the missing digits aren’t in this copy. Export the file again from the system it came from.</p>
    </PostPage>
  );
}
