import Link from "next/link";
import { Edi856Tool } from "@/components/tool/EdiTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("edi856");

export default function Page() {
  return (
    <ToolPage id="edi856" tool={<Edi856Tool />}>
      <h2>The short answer</h2>
      <p>
        An 856, or ASN, is a packing list in which every <code>HL</code> line opens a new level: shipment, order, carton, or item. The second value
        on HL names the level it sits inside, so you can follow the numbers from an item up to its carton and order.
      </p>

      <h2>Why it happens</h2>
      <p>
        No other common EDI document is nested. The file is flat, but it describes boxes inside pallets inside a truck, and nothing in the text is
        indented. A shipment with 200 cartons has more than 400 levels, and a single wrong number puts items in the wrong box.
      </p>
      <p>
        That matters, because the buyer’s warehouse receives by scanning. If a carton’s barcode isn’t in the notice, or is there twice, someone has
        to open the box, and the supplier often gets a chargeback.
      </p>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Give each HL line its own row on paper or in a sheet, with its number, the number it’s inside, and its letter.</li>
        <li>The letters are <code>S</code> for shipment, <code>O</code> for order, <code>T</code> for pallet, <code>P</code> for carton, and <code>I</code> for item.</li>
        <li>Under each carton, copy the long number from <code>MAN</code>. It has to match the barcode on the box.</li>
        <li>Under each item, <code>LIN</code> has the item numbers and <code>SN1</code> has the quantity that shipped.</li>
        <li>Under each order, <code>PRF</code> has the purchase order number.</li>
        <li>At the end, compare <code>CTT</code> with your count of HL lines.</li>
      </ol>

      <h2>Example</h2>
      <Example
        beforeLabel="In the file"
        afterLabel="As a packing list"
        before={"HL*2*1*O~\nPRF*PO-48213~\nHL*3*2*P~\nMAN*GM*00100360002914520017~\nHL*4*3*I~\nLIN**UP*036000291452~\nSN1**10*EA~"}
        after={"Order PO-48213\n  Carton 00100360002914520017\n    10 each, UPC 036000291452"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t see the boxes. It finds carton numbers that repeat or are missing, but not one that differs from the printed label.</li>
        <li>Retailers have their own rules for an ASN, such as which label number to use and how soon to send it. Those aren’t checked.</li>
        <li>Partners count <code>CTT</code> in two ways, by levels or by items. Either one passes here.</li>
        <li>Level letters other than the five above are read, but their details aren’t given a column of their own.</li>
        <li>It can’t make or correct an ASN, or print labels.</li>
      </ul>
      <p>
        Did fewer items ship than you expected? <Link href={toolPath("edi855")}>Check what the seller promised in the 855</Link>. When the bill arrives,{" "}
        <Link href={toolPath("edi810")}>compare these quantities with the 810</Link>.
      </p>
    </ToolPage>
  );
}
