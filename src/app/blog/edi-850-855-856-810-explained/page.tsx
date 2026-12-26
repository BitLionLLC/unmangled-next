import Link from "next/link";
import { Example } from "@/components/ToolPage";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { toolPath } from "@/config/tools";

const slug = "edi-850-855-856-810-explained";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        The 850 is the order, the 855 is the seller’s reply, the 856 says what was shipped, and the 810 is the invoice. The buyer sends the first,
        and the seller sends the other three. All of them carry the same purchase order number, which ties them together.
      </p>

      <h2>The documents at a glance</h2>
      <Facts
        label="Common X12 documents for an order"
        head={["Number", "Name", "Sent by", "What it says"]}
        rows={[
          ["850", "Purchase order", "Buyer", "Please send these items, at these prices, to this address"],
          ["855", "Purchase order acknowledgment", "Seller", "Yes, no, or yes with changes"],
          ["860", "Purchase order change", "Buyer", "Change the order I already sent"],
          ["856", "Ship notice, or ASN", "Seller", "This is on its way, packed like this"],
          ["810", "Invoice", "Seller", "Please pay this amount"],
          ["997", "Functional acknowledgment", "Whoever received a file", "Your file arrived, and it could or couldn’t be read"],
        ]}
      />
      <p>The numbers belong to X12, the EDI standard used mostly in North America. In Europe, you’ll more often meet EDIFACT, where the order is called ORDERS and the invoice INVOIC.</p>

      <h2>One order from start to finish</h2>
      <h3>1. The buyer sends an 850</h3>
      <p>
        A store orders 24 desk lamps. The <code>BEG</code> line has the order number and date, and each <code>PO1</code> line is one item.
      </p>
      <Example
        beforeLabel="In the 850"
        before={"BEG*00*SA*PO-48213**20260302~\nPO1*1*24*EA*9.95**UP*036000291452~"}
        afterLabel="In plain English"
        after={"Order PO-48213, March 2, 2026\nLine 1: 24 each at 9.95\n  UPC 036000291452"}
      />
      <h3>2. The seller answers with an 855</h3>
      <p>
        The seller accepts the order, rejects it, or accepts it with changes, such as 20 lamps instead of 24. Not every buyer asks for this
        document, but many large ones do, often within a day or two.
      </p>
      <h3>3. The seller ships and sends an 856</h3>
      <p>
        The ship notice should arrive before the truck does. It lists which item is in which carton, usually with the number printed on each
        carton’s barcode label, so the warehouse can scan a box instead of counting what’s in it. It’s the most detailed of the four, and mistakes in it are a
        common reason for chargebacks, the fees that buyers deduct when a supplier breaks their rules.
      </p>
      <h3>4. The seller sends an 810</h3>
      <p>
        The invoice repeats the items and adds freight, allowances, and tax. The total is on the <code>TDS</code> line without a decimal point, so{" "}
        <code>TDS*30944</code> means 309.44. The buyer’s system compares the invoice with the order and with what arrived. If all three agree, it gets paid.
      </p>

      <h2>997 or 855: which one confirms my order?</h2>
      <p>Only the 855. The two are easily confused, because both are called acknowledgments:</p>
      <ul>
        <li><strong>A 997 is about the file.</strong> It’s usually sent automatically, for any kind of document. It says that the structure was readable, and nothing about the content.</li>
        <li><strong>An 855 is about the order.</strong> It says what the seller will do.</li>
      </ul>
      <p>So a 997 with no errors can be followed by an 855 that rejects the whole order.</p>

      <h2>When something doesn’t match</h2>
      <p>Compare the documents in the order they were sent. The first one that differs is where the problem began:</p>
      <ul>
        <li><strong>Price:</strong> compare <code>PO1</code> in the 850 with <code>IT1</code> in the 810. Check the unit too, because a price per case is easily read as a price per piece.</li>
        <li><strong>Quantity:</strong> see if the 855 changed it, and if the 856 shows a partial shipment.</li>
        <li><strong>Total:</strong> add up the lines, charges, and taxes of the 810. <Link href={toolPath("edi810")}>The 810 reader does this for you</Link>.</li>
        <li><strong>Order number:</strong> it should be exactly the same in every document, including dashes and leading zeros.</li>
      </ul>

      <h2>Reading the files yourself</h2>
      <p>
        You don’t need EDI software to look inside. An X12 file is text, with a short code at the start of each segment. You can open
        an <Link href={toolPath("edi850")}>850</Link>, <Link href={toolPath("edi855")}>855</Link>, <Link href={toolPath("edi856")}>856</Link>,{" "}
        <Link href={toolPath("edi810")}>810</Link>, or <Link href={toolPath("edi997")}>997</Link> here and see it in plain English.
      </p>
      <p>
        One caution: every buyer uses the standard a little differently and publishes its own guide. If that guide and a general explanation like this one disagree,
        the guide is right.
      </p>
    </PostPage>
  );
}
