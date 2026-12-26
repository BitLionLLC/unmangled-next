import Link from "next/link";
import { Edi855Tool } from "@/components/tool/EdiTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("edi855");

export default function Page() {
  return (
    <ToolPage id="edi855" tool={<Edi855Tool />}>
      <h2>The short answer</h2>
      <p>
        An 855 is the seller’s reply to your purchase order, and the second value on <code>BAK</code> gives the overall answer. Below each{" "}
        <code>PO1</code>, one or more <code>ACK</code> lines say what happens to that item: how many you’ll get, and when.
      </p>

      <h2>Why it happens</h2>
      <p>
        An 855 can say yes at the top and no further down. These are easy to miss when you only check that a reply came in:
      </p>
      <ul>
        <li><strong>A split line:</strong> 20 lamps ship now and 4 come later, as two ACK lines under one item.</li>
        <li><strong>A new price:</strong> the seller accepts the item, but not at the price you sent.</li>
        <li><strong>A substitute:</strong> a different item number appears at the end of the ACK line.</li>
        <li><strong>A backorder:</strong> the item isn’t refused, but it has no firm date.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Look at <code>BAK</code> first. <code>AK</code> or <code>AD</code> means the order stands, <code>AC</code> means something changed, and <code>RJ</code> or <code>RD</code> means no.</li>
        <li>Go through the items one at a time. Everything between one PO1 and the next is about the same item.</li>
        <li>Read the first value of each <code>ACK</code>: <code>IA</code> is accepted, <code>IQ</code> is a changed quantity, <code>IB</code> is a backorder, and <code>IR</code> is a rejection.</li>
        <li>Add up the ACK quantities that were accepted, and compare them with what you ordered.</li>
        <li>Send the seller your answer to any change you can’t live with, before the goods leave.</li>
      </ol>

      <h2>Example</h2>
      <Example
        beforeLabel="In the file"
        afterLabel="In plain English"
        before={"BAK*00*AC*PO-48213*20260302~\nPO1*1*24*EA*9.95**UP*036000291452~\nACK*IQ*20*EA*069*20260309~\nACK*IB*4*EA*069*20260320~"}
        after={"Reply to order PO-48213:\naccepted with changes\nLine 1, 24 lamps ordered\n  20 promised for 2026-03-09\n  4 out of stock until 2026-03-20"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It sees only the reply, not your order. If the seller changed a quantity on the PO1 line itself, nothing here can tell. Compare the lines with your own list to be sure.</li>
        <li>Prices on ACK lines are rare and differ by partner, so they’re listed under “Other details” and not compared.</li>
        <li>An answer code that isn’t on our list is shown as the code, and counted as unclear, not as a yes.</li>
        <li>It doesn’t read the 865, which answers a changed order.</li>
      </ul>
      <p>
        Need the original for comparison? <Link href={toolPath("edi850")}>Open the 850</Link>. Once the goods are on their way,{" "}
        <Link href={toolPath("edi856")}>the 856 shows what was really packed</Link>.
      </p>
    </ToolPage>
  );
}
