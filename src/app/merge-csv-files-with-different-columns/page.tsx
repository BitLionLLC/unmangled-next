import Link from "next/link";
import { MergeTool } from "@/components/tool/MergeTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("merge");

export default function Page() {
  return (
    <ToolPage id="merge" tool={<MergeTool />}>
      <h2>The short answer</h2>
      <p>
        Line the files up by column name, not by position, and leave a cell empty where a file doesn’t have that column.
        Pasting one file under another only works when both have the same columns in the same order.
      </p>

      <h2>Why it happens</h2>
      <p>Files from the same system often drift apart over time, and files from different systems rarely agree at all:</p>
      <ul>
        <li><strong>A different order:</strong> one export starts with the name, the next with the ID.</li>
        <li><strong>A new column:</strong> a field was added in March, so earlier files don’t have it.</li>
        <li><strong>Different names for one thing:</strong> Email, E-mail, and Contact address.</li>
        <li><strong>Repeated headings:</strong> joining files in a command window leaves each file’s header in the middle of the data.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Put the files in one folder. On the Data tab, get data from a folder, then choose Combine.</li>
        <li>Check the result closely. By default, Power Query takes the columns from one sample file, so a column that only exists in another file can be missing.</li>
        <li>To be sure, load each file as its own query, rename the columns to match, and use Append Queries. It lines columns up by name.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Import each CSV as a new sheet in one spreadsheet.</li>
        <li>Give every sheet the same columns in the same order, and add empty ones where needed.</li>
        <li>Paste the rows of each sheet under the first, without the headings.</li>
      </ol>

      <h2>Example</h2>
      <p>The second file has its columns in another order, writes “E-mail”, and adds a phone number.</p>
      <Example
        beforeLabel="Two files"
        afterLabel="Merged"
        before={"id,name,email\n1,Ada Park,ada@example.com\n2,Sam Lee,sam@example.com\n\nE-mail,ID,Name,Phone\nivo@example.com,3,Ivo Brandt,555-0104"}
        after={"id,name,email,Phone\n1,Ada Park,ada@example.com,\n2,Sam Lee,sam@example.com,\n3,Ivo Brandt,ivo@example.com,555-0104"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It matches headings that differ only in capital letters, spaces, or punctuation. It won’t assume that “Surname” means “Last name”, but you can match them yourself.</li>
        <li>It stacks rows. It doesn’t join files side by side, such as adding prices from one list to the products in another.</li>
        <li>It doesn’t change values. If one file writes dates another way, <Link href={toolPath("dates")}>fix the dates</Link> afterward.</li>
        <li>It takes up to 50 files at a time, and each one needs a header row.</li>
      </ul>
    </ToolPage>
  );
}
