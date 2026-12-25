import { DuplicatesTool } from "@/components/tool/DuplicatesTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";

export const metadata = toolMetadata("duplicates");

export default function Page() {
  return (
    <ToolPage id="duplicates" tool={<DuplicatesTool />}>
      <h2>The short answer</h2>
      <p>
        Decide which columns make two rows “the same”, such as an email address or an order number, and keep one row from
        each matching group. Comparing whole rows only finds exact copies and misses the same person entered twice.
      </p>

      <h2>Why it happens</h2>
      <ul>
        <li><strong>Overlapping exports:</strong> January and “last 90 days” both contain the same orders.</li>
        <li><strong>The same import run twice:</strong> every row appears again, often at the end of the file.</li>
        <li><strong>One person, two entries:</strong> the email is the same but the phone number was only filled in once.</li>
        <li><strong>Near matches:</strong> a trailing space or a capital letter makes two equal values look different to a computer.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Work on a copy. Select the data, and on the Data tab choose Remove Duplicates.</li>
        <li>Tick only the columns that have to match, then confirm.</li>
        <li>Excel keeps the first row of each group and tells you how many it removed, but not which ones. To keep the newest instead, sort by date first, newest at the top.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Select the data. In the Data menu, choose Data cleanup, then Remove duplicates.</li>
        <li>Say whether there’s a header row, tick the columns to compare, and confirm.</li>
        <li>To see the duplicates before you delete them, add a column with <code>=COUNTIF(C:C, C2)</code> and look for numbers above 1.</li>
      </ol>

      <h2>Example</h2>
      <p>Compared by email, ignoring spaces and capital letters, and keeping the row with the most filled cells.</p>
      <Example
        before={"id,name,email,phone\n102,Sam Lee,sam@example.com,\n103,Mia Cole,mia@example.com,555-0103\n104,Sam Lee,Sam@Example.com ,555-0102"}
        after={"id,name,email,phone\n103,Mia Cole,mia@example.com,555-0103\n104,Sam Lee,Sam@Example.com ,555-0102"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It doesn’t find similar spellings. “Jon Smith” and “John Smith” count as different.</li>
        <li>It keeps one whole row from each group. It doesn’t combine a phone number from one with an address from another.</li>
        <li>Rows with nothing in the compared columns always stay, because two blanks don’t show that the rows are the same.</li>
        <li>You can pick rows by hand in the first 30 groups. The rest follow the rule you choose.</li>
        <li>Numbers are compared as text, so 10 and 10.0 are different.</li>
      </ul>
    </ToolPage>
  );
}
