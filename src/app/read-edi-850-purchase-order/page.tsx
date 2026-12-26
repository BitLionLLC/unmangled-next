import Link from "next/link";
import { Edi850Tool } from "@/components/tool/EdiTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("edi850");

export default function Page() {
  return (
    <ToolPage id="edi850" tool={<Edi850Tool />}>
      <h2>The short answer</h2>
      <p>
        An 850 is a purchase order written for computers. The order number is on the <code>BEG</code> line, addresses follow{" "}
        <code>N1</code>, and each <code>PO1</code> line is one item with its quantity, unit, and price.
      </p>

      <h2>Why it happens</h2>
      <p>
        Large retailers and distributors send orders as X12 EDI, a format made to be short and exact, not readable. You usually meet the
        raw file when an EDI service rejects an order, when a new partner sends a test, or when the system that normally reads it is down.
      </p>
      <p>
        Two things make it hard to read. The separators change from file to file, and most values are codes: <code>EA</code> means each,
        <code> ST</code> after N1 means ship to, and <code>037</code> means ship no earlier than.
      </p>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Open the file in a text editor. The fourth character, right after <code>ISA</code>, separates the values. It’s often <code>*</code>.</li>
        <li>Find the character at the end of the ISA line, often <code>~</code>. Replace it with a line break, so each segment is on its own line.</li>
        <li>Find <code>BEG</code>. The third value is the order number, and the fifth is the date.</li>
        <li>Read each <code>N1</code> group: <code>ST</code> is ship to and <code>BT</code> is bill to. The street is on N3, and the city on N4.</li>
        <li>On each <code>PO1</code> line, the values are line, quantity, unit, and price. After those come pairs: a code such as <code>UP</code>, then the UPC.</li>
      </ol>
      <h3>In Excel or Google Sheets</h3>
      <p>Paste the PO1 lines, then split them into columns at the separator. Set the UPC columns to text first, or leading zeros are lost.</p>

      <h2>Example</h2>
      <Example
        beforeLabel="In the file"
        afterLabel="In plain English"
        before={"BEG*00*SA*PO-48213**20260302~\nDTM*037*20260309~\nN1*ST*Harbor Goods Reno*92*0044~\nPO1*1*24*EA*9.95**UP*036000291452~\nPID*F****Desk lamp, brass~"}
        after={"Original order PO-48213, 2026-03-02\nShip no earlier than 2026-03-09\nShip to Harbor Goods Reno, ID 0044\nLine 1: 24 each at 9.95\n  UPC 036000291452\n  Desk lamp, brass"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>The labels are our own plain-English explanations, not the official X12 wording. Your partner’s guide has the final say on what a code means.</li>
        <li>Codes and segments without a label here are shown exactly as they are, never guessed at.</li>
        <li>It reads X12 850s. EDIFACT orders, which start with UNA or UNB, are a different format.</li>
        <li>It doesn’t check a partner’s own rules, and it can’t send an acknowledgment (997 or 855).</li>
        <li>It only reads the file. You can’t edit the order here and save it as EDI again.</li>
      </ul>
      <p>Did the seller answer? <Link href={toolPath("edi855")}>See what the 855 accepts</Link>. Got the invoice for this order? <Link href={toolPath("edi810")}>Read an EDI 810 and check its total</Link>.</p>
    </ToolPage>
  );
}
