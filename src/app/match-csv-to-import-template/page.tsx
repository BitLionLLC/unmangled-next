import Link from "next/link";
import { TemplateTool } from "@/components/tool/TemplateTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("template");

export default function Page() {
  return (
    <ToolPage id="template" tool={<TemplateTool />}>
      <h2>The short answer</h2>
      <p>
        Download the sample file from the program’s import page and give your CSV the same headings, spelled the same way and in the same order.
        Leave out columns the template doesn’t have, and add an empty one for each that you can’t fill.
      </p>

      <h2>Why it happens</h2>
      <p>Every program has its own names for the same things. An importer reads the headings to decide where each value goes, and it can stop at:</p>
      <ul>
        <li><strong>A different name:</strong> “E-mail” where it wants “Email Address”.</li>
        <li><strong>A missing column:</strong> some headings are required, even if every cell below them is empty.</li>
        <li><strong>An extra column:</strong> a few importers refuse a file with a heading they don’t know.</li>
        <li><strong>The wrong position:</strong> older systems ignore the names and go by order alone.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Open the template and your file. Set codes and phone numbers to Text on the way in, or they lose their first zeros.</li>
        <li>In the template, click under the first heading and paste the matching column from your file, without its own heading.</li>
        <li>Do the same for every other heading. Always copy whole columns, because sorting or filtering in between mixes up the rows.</li>
        <li>Delete any sample rows that came with the template, then save as CSV UTF-8.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>
        Put your file on a sheet named Data. On another sheet, <code>=CHOOSECOLS(Data!A2:Z, 3, 1, 5)</code> lists its third, first, and fifth columns in that order. Type the template’s headings above them.
      </p>

      <h2>Example</h2>
      <p>The template asks for First Name, Email, Phone, and Country. The country is the same for everyone, so it’s typed once.</p>
      <Example
        before={"E-mail,Given name,Note,Tel\nada@example.com,Ada,VIP,555-0101\nsam@example.com,Sam,,555-0102"}
        after={"First Name,Email,Phone,Country\nAda,ada@example.com,555-0101,US\nSam,sam@example.com,555-0102,US"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It doesn’t know the other program’s rules, such as which values a status may have or how long a name can be. For Shopify products there’s <Link href={toolPath("shopify")}>a checker that does</Link>.</li>
        <li>It can’t split a full name into two columns, or join two columns into one.</li>
        <li>Suggestions come from the headings only. Look at the preview to see that each column really holds what its new name says.</li>
        <li>It arranges values without rewriting them. If the import wants another date format, <Link href={toolPath("dates")}>change that</Link> as a separate step.</li>
      </ul>
    </ToolPage>
  );
}
