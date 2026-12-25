import Link from "next/link";
import { ShopifyTool } from "@/components/tool/ShopifyTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";
import { shopifySources } from "@/lib/tools/shopify-rules";

export const metadata = toolMetadata("shopify");

export default function Page() {
  return (
    <ToolPage id="shopify" tool={<ShopifyTool />}>
      <h2>The short answer</h2>
      <p>
        Most failed imports come down to a missing Title, rows that don’t share the right handle, two variants with the same
        options, or a price or image link in the wrong form. Fix those in the file, save it as UTF-8 with commas, and import it again.
      </p>

      <h2>Why it happens</h2>
      <p>One Shopify product can take up several rows, and Shopify uses the handle to tie them together. That makes these files easy to break:</p>
      <ul>
        <li><strong>Handles:</strong> only letters, numbers, and dashes are allowed. If a handle has no title in any of its rows, Shopify ignores it.</li>
        <li><strong>Variants:</strong> two rows of one product can’t have the same option values. Shopify answers with “options are not unique”.</li>
        <li><strong>Prices:</strong> only the number, such as 9.99. A currency symbol isn’t allowed.</li>
        <li><strong>Images:</strong> each row holds one link, and it must open for anyone without a password.</li>
        <li><strong>Sorting:</strong> sorting the file in a spreadsheet can separate images and variants from their product.</li>
        <li><strong>Stock settings:</strong> if Shopify tracks the stock, the overselling and fulfillment columns can’t be blank.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel or Google Sheets</h3>
      <ol>
        <li>Compare your headings with <a href={shopifySources.template} rel="noopener noreferrer">Shopify’s current template</a>. Capital letters count.</li>
        <li>Check that every product’s rows sit together and share one handle, with the title on the first.</li>
        <li>Remove currency symbols from the price columns, and look for blanks.</li>
        <li>Within each product, check that no two rows have the same option values.</li>
        <li>Paste a few image links into a private browser window. Each should show the image and nothing else.</li>
        <li>Save as “CSV UTF-8” in Excel, or download as CSV from Sheets. Don’t sort first.</li>
      </ol>
      <p>
        Barcodes and SKUs can <Link href={toolPath("zeros")}>lose their leading zeros</Link> when a CSV is opened in Excel, so
        check those columns too.
      </p>

      <h2>Example</h2>
      <p>The handle has a space, and the price has a currency symbol.</p>
      <Example
        before={"Title,URL handle,Option1 name,Option1 value,Price\nCanvas Tote,canvas tote,Color,Natural,$24.00\n,canvas tote,,Black,$24.00"}
        after={"Title,URL handle,Option1 name,Option1 value,Price\nCanvas Tote,canvas-tote,Color,Natural,24.00\n,canvas-tote,,Black,24.00"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t see your store, so it doesn’t know which handles are already in use there.</li>
        <li>It doesn’t open image links, because that would send them over the network. It checks only how each link is written.</li>
        <li>It leaves missing titles, repeated variants, and broken links for you to fix, since the right value isn’t in the file.</li>
        <li>It has no rules for metafields, Google Shopping columns, or columns added by other apps. It names the columns it didn’t check.</li>
        <li>When you update existing products, a blank cell can overwrite what’s in your store. The tool doesn’t warn about each one.</li>
        <li>Passing every check doesn’t guarantee the import. Export your current products first so you have a backup.</li>
      </ul>

      <h2>Where the rules come from</h2>
      <p>
        We read Shopify’s own pages on <time dateTime={shopifySources.verified}>December 24, 2026</time>, and check only what they say:{" "}
        <a href={shopifySources.format} rel="noopener noreferrer">using CSV files</a>,{" "}
        <a href={shopifySources.problems} rel="noopener noreferrer">common import issues</a>, and{" "}
        <a href={shopifySources.importing} rel="noopener noreferrer">importing products</a>. Where those pages disagree, the tool
        asks you to check instead of calling it an error. This site isn’t connected to Shopify.
      </p>
    </ToolPage>
  );
}
