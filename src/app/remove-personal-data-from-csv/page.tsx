import { MaskTool } from "@/components/tool/MaskTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";

export const metadata = toolMetadata("mask");

export default function Page() {
  return (
    <ToolPage id="mask" tool={<MaskTool />}>
      <h2>The short answer</h2>
      <p>
        Delete every column the other person doesn’t need, and replace names and email addresses in the rest with made-up codes.
        Then read the free-text columns yourself, because phone numbers and names hide in notes and comments.
      </p>

      <h2>Why it happens</h2>
      <p>You need to send a sample to a contractor, a support team, or a chatbot, and the export has far more in it than they need:</p>
      <ul>
        <li><strong>Exports include everything:</strong> an order list carries the buyer’s address, even when the question is about shipping weights.</li>
        <li><strong>Notes fields collect surprises:</strong> “call Ada on her cell”, followed by the number.</li>
        <li><strong>Hidden isn’t gone:</strong> a column hidden in a spreadsheet is still in the file, and it shows again after one click.</li>
        <li><strong>Small details add up:</strong> without any name, a birth date, a postal code, and a job title can point to one person.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Work on a copy, and delete the columns nobody asked for. Don’t hide them.</li>
        <li>For a name in column B, add a column with <code>=&quot;person-&quot;&amp;MATCH(B2, B:B, 0)</code>. Repeated names get the same code.</li>
        <li>Fill it down, copy it, and paste it over column B as values only. If you leave the formula, it still points at the names.</li>
        <li>Search the remaining columns for @ to find email addresses inside longer text.</li>
        <li>Save as CSV. A workbook can keep earlier values, comments, and the author’s name.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <p>The same steps work. Share a downloaded copy instead of the sheet, because its version history shows the original to anyone who can edit it.</p>

      <h2>Example</h2>
      <p>Ada ordered twice. Her code is the same both times, so you can still count orders per customer.</p>
      <Example
        before={"order,name,email,total,notes\n1001,Ada Park,ada@example.com,19.90,Call 555-010-0101\n1002,Sam Lee,sam@example.com,45.00,\n1003,Ada Park,ada@example.com,4.50,Gift"}
        after={"order,name,email,total,notes\n1001,name-1,person1@example.com,19.90,Call [phone]\n1002,name-2,person2@example.com,45.00,\n1003,name-1,person1@example.com,4.50,Gift"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t promise that nobody can be identified. It replaces what you tell it to, and the rest is up to your own judgment.</li>
        <li>It doesn’t recognize names inside sentences, only in a column of their own.</li>
        <li>Order numbers, usernames, and links can lead back to a person too. They look like ordinary text, so set those columns yourself.</li>
        <li>Phone numbers in unusual styles may be missed, and a long reference number may be taken for one.</li>
        <li>Codes start again with each file. Two files hidden separately can’t be matched to each other afterward.</li>
      </ul>
    </ToolPage>
  );
}
