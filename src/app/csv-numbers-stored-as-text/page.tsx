import { NumbersTool } from "@/components/tool/NumbersTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";

export const metadata = toolMetadata("numbers");

export default function Page() {
  return (
    <ToolPage id="numbers" tool={<NumbersTool />}>
      <h2>The short answer</h2>
      <p>
        Remove currency signs and thousands separators, and use one decimal mark in the whole column, so that $1,200.50 becomes 1200.50 everywhere.
        Before you replace any commas, find out whether they separate thousands or start the decimals, or 2,5 kg will turn into 25.
      </p>

      <h2>Why it happens</h2>
      <p>A CSV has no number type. Each program looks at the characters and decides, and any of these can make it give up:</p>
      <ul>
        <li><strong>Signs around the amount:</strong> $, €, USD, or a percent sign.</li>
        <li><strong>Another country’s habits:</strong> 1.250,50 in Germany is 1,250.50 in the United States and 1 250,50 in France.</li>
        <li><strong>Accounting style:</strong> (45.00) or 45.00- for a negative amount.</li>
        <li><strong>Spaces you can’t see:</strong> web pages and some accounting programs put a non-breaking space between thousands.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Select the column and choose Text to Columns on the Data tab.</li>
        <li>Go to the last step and click Advanced. Enter the decimal and thousands separators that your file uses, not the ones you want.</li>
        <li>Click Finish. Amounts that are still on the left side of their cells weren’t understood.</li>
        <li>For those, use Find and Replace on the currency sign. To remove a non-breaking space, copy one out of a cell and paste it in the Find box.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Under File, Settings, set the locale to the country the numbers came from before you import.</li>
        <li>Import the file, check a few amounts, then switch the locale back.</li>
        <li>For a mixed column, <code>=VALUE(REGEXREPLACE(A2, &quot;[^0-9.-]&quot;, &quot;&quot;))</code> cleans amounts that have a dot before the decimals. It ruins those with a comma, so filter them out first.</li>
      </ol>

      <h2>Example</h2>
      <p>Three countries’ styles and one refund. Nothing in the last amount tells you what its comma means, so the file’s owner decided it marks thousands.</p>
      <Example
        before={"invoice,amount\n1001,\"$1,200.00\"\n1002,\"€1.250,50\"\n1003,(45.00)\n1004,\"1 980,75\"\n1005,\"2,310\""}
        after={"invoice,amount\n1001,1200.00\n1002,1250.50\n1003,-45.00\n1004,1980.75\n1005,2310"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It doesn’t convert money. €100 becomes 100, with EUR or € in a column of its own if you want to keep track.</li>
        <li>One answer covers every unclear number in a column. If a column has both meanings, leave those and correct them where they came from.</li>
        <li>Words such as “12k” or “three” aren’t turned into digits.</li>
        <li>A value that starts with zeros, like 00412, is taken for a code and left alone.</li>
        <li>Numbers in scientific notation, such as 1.5E+06, are left as they are, since digits may already be lost.</li>
      </ul>
    </ToolPage>
  );
}
