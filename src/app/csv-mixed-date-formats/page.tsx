import { DatesTool } from "@/components/tool/DatesTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";

export const metadata = toolMetadata("dates");

export default function Page() {
  return (
    <ToolPage id="dates" tool={<DatesTool />}>
      <h2>The short answer</h2>
      <p>
        Convert every date to one format, ideally year first, as in 2026-04-03. Before you do, find out who wrote the
        dates such as 03/04/2026, because nothing in the date itself says whether it means April 3 or March 4.
      </p>

      <h2>Why it happens</h2>
      <ul>
        <li><strong>Two countries:</strong> most of the world writes the day first, and the United States writes the month first.</li>
        <li><strong>Several sources:</strong> a shop system, a form, and someone typing by hand each have their own style.</li>
        <li><strong>A spreadsheet in between:</strong> when a CSV is opened and saved, dates are rewritten in the style of that computer. Those it doesn’t recognize stay as they were, so one column ends up with both.</li>
        <li><strong>Day numbers:</strong> Excel counts days from 1900 and sometimes exports the count, such as 46115.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Import the CSV through the Data tab and set the date column to Text, so that nothing is converted on the way in.</li>
        <li>Sort the column. Values above 12 in the first or second place show which order that source uses.</li>
        <li>Select dates that share one order, choose Text to Columns, and in the last step pick Date with DMY or MDY.</li>
        <li>Format the column as <code>yyyy-mm-dd</code>, then save as CSV.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Turn off “Convert text to numbers, dates, and formulas” when you import.</li>
        <li>For day-first dates with slashes, use <code>=DATE(INDEX(SPLIT(A2,&quot;/&quot;),3), INDEX(SPLIT(A2,&quot;/&quot;),2), INDEX(SPLIT(A2,&quot;/&quot;),1))</code>. For month-first dates, swap the 2 and the 1.</li>
        <li>Format the result as a date with the year first.</li>
      </ol>

      <h2>Example</h2>
      <p>Line 4 could be read two ways. Here the owner of the file chose day first.</p>
      <Example
        before={"order,ordered\n1001,2026-01-14\n1002,25/01/2026\n1003,03/04/2026\n1004,\"May 4, 2026\""}
        after={"order,ordered\n1001,2026-01-14\n1002,2026-01-25\n1003,2026-04-03\n1004,2026-05-04"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t know what 03/04/2026 means. It shows any evidence from the same column, and you decide.</li>
        <li>Your choice applies to every unclear date in a column. If one column mixes both orders, leave those dates and fix them at the source.</li>
        <li>It reads month names in English only.</li>
        <li>It doesn’t convert time zones. A time after the date is kept exactly as written.</li>
        <li>Dates that don’t exist, such as 30/02/2026, stay as they are and are counted for you.</li>
      </ul>
    </ToolPage>
  );
}
