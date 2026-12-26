import Link from "next/link";
import { Edi810Tool } from "@/components/tool/EdiTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("edi810");

export default function Page() {
  return (
    <ToolPage id="edi810" tool={<Edi810Tool />}>
      <h2>The short answer</h2>
      <p>
        An 810 is an invoice in EDI form, with the total on the <code>TDS</code> line and no decimal point: 61380 means 613.80. To check
        it, add up quantity times price on every <code>IT1</code> line, then add charges and taxes and take off allowances.
      </p>

      <h2>Why it happens</h2>
      <p>Buyers’ systems often reject an 810 when its total doesn’t match its parts. Common reasons:</p>
      <ul>
        <li><strong>The decimal point:</strong> TDS and SAC amounts leave it out, while IT1 prices and TXI taxes include it. Mixing them up makes an amount 100 times too big or small.</li>
        <li><strong>A charge that’s only in the total:</strong> freight was added to TDS, but there’s no SAC line for it.</li>
        <li><strong>An allowance with the wrong letter:</strong> <code>A</code> takes money off, and <code>C</code> adds it.</li>
        <li><strong>Rounding:</strong> one system rounds each line, and the other rounds only the total.</li>
        <li><strong>Price per hundred:</strong> the fifth value on IT1 can say that the price isn’t for one unit.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Open the file in a text editor and put each segment on its own line. The character at the end of the ISA line ends every segment.</li>
        <li>For each <code>IT1</code> line, multiply the second value (quantity) by the fourth (price).</li>
        <li>For each <code>SAC</code> line, put a decimal point two digits from the right of the fifth value. Add it for <code>C</code>, and subtract it for <code>A</code>.</li>
        <li>Add the second value of each <code>TXI</code> line. It already has its decimal point.</li>
        <li>Compare the result with the first value of <code>TDS</code>, also with two decimals.</li>
      </ol>
      <h3>In Excel or Google Sheets</h3>
      <p>Paste the IT1 lines, split them at the separator, and use <code>=SUMPRODUCT(C2:C50, E2:E50)</code> on the quantity and price columns.</p>

      <h2>Example</h2>
      <p>The lines, tax, and freight add up to 299.44, but the invoice asks for 309.44.</p>
      <Example
        beforeLabel="In the file"
        afterLabel="Checked"
        before={"IT1*1*24*EA*9.95**UP*036000291452~\nTDS*30944~\nTXI*ST*28.14~\nSAC*C*D240***3250~"}
        after={"24 × 9.95      238.80\nTax             28.14\nFreight         32.50\nAdds up to     299.44\nInvoice says   309.44\nDifference      10.00"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can show that a total is wrong, but not which side is right. Ask the sender.</li>
        <li>Charges given only as a percentage or a rate, with no amount, can’t be added. The check says when that happens.</li>
        <li>Partners sometimes agree on their own way to use a segment. If they do, a correct invoice can look wrong here.</li>
        <li>Codes and segments without a plain-English label are shown exactly as they are.</li>
        <li>It reads X12 810s, not EDIFACT invoices, and it can’t save a corrected EDI file.</li>
      </ul>
      <p>Was the invoice rejected? <Link href={toolPath("edi997")}>Find the reason in the 997</Link>. Want to see what was ordered? <Link href={toolPath("edi850")}>Read the EDI 850 purchase order</Link>.</p>
    </ToolPage>
  );
}
