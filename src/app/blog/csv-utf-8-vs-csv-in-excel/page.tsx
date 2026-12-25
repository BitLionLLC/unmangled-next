import Link from "next/link";
import { Example } from "@/components/ToolPage";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { postPath } from "@/config/posts";
import { toolPath } from "@/config/tools";

const slug = "csv-utf-8-vs-csv-in-excel";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        Choose <strong>CSV UTF-8 (Comma delimited)</strong>. It can store every letter in every language. The plain <strong>CSV (Comma
        delimited)</strong> option uses an older character set, and any letter that isn’t in it is saved as a question mark.
      </p>

      <h2>What the options mean</h2>
      <Facts
        label="CSV formats in Excel’s Save As list"
        head={["In the Save As list", "Letters it can store", "Use it for"]}
        rows={[
          ["CSV UTF-8 (Comma delimited)", "All of them", "Almost everything"],
          ["CSV (Comma delimited)", "Those of your computer’s region, such as Western European", "Older programs that ask for ANSI or Windows-1252"],
          ["CSV (Macintosh)", "An old Mac character set", "Very old Mac programs"],
          ["CSV (MS-DOS)", "An old DOS character set", "Very old DOS programs"],
          ["Unicode Text", "All of them", "Programs that ask for tabs and UTF-16"],
        ]}
      />
      <p>If your file has only plain English letters and digits, the first two give nearly the same result. That’s why the difference goes unnoticed until the first José.</p>

      <h2>What goes wrong with plain CSV</h2>
      <p>On a computer with Western European settings, é and ü survive, but Cyrillic, Thai, or Japanese letters don’t:</p>
      <Example
        beforeLabel="In the worksheet"
        before={"id,name\n1,José Ruiz\n2,Иван Петров\n3,山田"}
        afterLabel="Saved as plain CSV"
        after={"id,name\n1,José Ruiz\n2,???? ??????\n3,??"}
      />
      <p>
        Those question marks are real question marks. The letters aren’t hidden behind them, and no tool can bring them back from that file. If the
        workbook is still open, save it again as CSV UTF-8.
      </p>
      <p>
        Row 1 isn’t safe either. The é is stored in the older way, and a program that expects UTF-8 will show <code>Jos�</code>.
      </p>

      <h2>The invisible marker</h2>
      <p>
        Excel puts three extra bytes at the start of a CSV UTF-8 file, called a byte order mark or BOM. When someone double-clicks the file, the
        marker tells Excel to read it as UTF-8. Without it, Excel often falls back to the older set, and José turns into JosÃ©.
      </p>
      <p>Some import programs don’t expect the marker. You can recognize the problem by these signs:</p>
      <ul>
        <li>The first heading shows up as <code>ï»¿id</code>.</li>
        <li>The import says the first column is missing, though you can see it.</li>
        <li>A script finds every column by name except the first.</li>
      </ul>
      <p>
        The fix is UTF-8 without the marker. Excel can’t save that, but most code editors can, and so can our{" "}
        <Link href={toolPath("encoding")}>encoding tool</Link>. In Python, read such a file with <code>encoding=&quot;utf-8-sig&quot;</code>.
      </p>

      <h2>Which one should I send?</h2>
      <ul>
        <li><strong>To a person with Excel:</strong> UTF-8 with the marker, or better, an XLSX workbook.</li>
        <li><strong>To an online store, CRM, or mailing tool:</strong> UTF-8. If the first column isn’t recognized, try it without the marker.</li>
        <li><strong>To Shopify:</strong> UTF-8. You can <Link href={toolPath("shopify")}>check a product file</Link> before you import it.</li>
        <li><strong>To an old program that shows Ã© for é:</strong> plain CSV may be the only thing it reads. Check that no question marks appeared.</li>
      </ul>

      <h2>How to see what a file uses</h2>
      <p>
        On Windows, open it in Notepad and look at the bottom right. It says “UTF-8”, “UTF-8 with BOM”, or “ANSI”. That last word is Notepad’s name for the
        older set of your region.
      </p>
      <p>
        Encoding is only one of the things Excel gets wrong on its own. See also{" "}
        <Link href={postPath("open-csv-in-excel-without-changing-data")}>how to open a CSV without changing your data</Link>.
      </p>
    </PostPage>
  );
}
