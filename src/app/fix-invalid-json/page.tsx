import Link from "next/link";
import { JsonTool } from "@/components/tool/JsonTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("json");

export default function Page() {
  return (
    <ToolPage id="json" tool={<JsonTool />}>
      <h2>The short answer</h2>
      <p>
        Go to the line named in the error, then look at the end of the line above it. Most invalid JSON has a comma too many,
        a comma too few, or quotation marks that aren’t straight double quotes.
      </p>

      <h2>Why it happens</h2>
      <p>JSON looks like JavaScript or Python code, but it allows much less:</p>
      <ul>
        <li><strong>Trailing commas:</strong> <code>[1, 2,]</code> works in code and fails in JSON.</li>
        <li><strong>Single quotes and bare names:</strong> <code>{"{name: 'Ada'}"}</code> has to be <code>{'{"name": "Ada"}'}</code>.</li>
        <li><strong>Comments:</strong> settings files often allow them. JSON itself doesn’t.</li>
        <li><strong>Python words:</strong> printing a dictionary gives <code>True</code> and <code>None</code>, not <code>true</code> and <code>null</code>.</li>
        <li><strong>Curly quotes:</strong> a word processor or chat app swapped them in.</li>
        <li><strong>A cut-off copy:</strong> the last brackets are missing.</li>
      </ul>
      <p>
        The line in an error message is where the parser gave up. When a comma is missing, that’s often one line after the real mistake.
      </p>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Open the file in a code editor, such as VS Code. It underlines the first mistake.</li>
        <li>Check that every item except the last is followed by a comma.</li>
        <li>Replace single and curly quotes around names and text with <code>&quot;</code>. Leave apostrophes inside text alone.</li>
        <li>Delete comments, and change <code>True</code>, <code>False</code>, and <code>None</code> to <code>true</code>, <code>false</code>, and <code>null</code>.</li>
        <li>Fix the first error, check again, and repeat. One mistake can cause several messages.</li>
      </ol>
      <p>Excel and Google Sheets can’t repair JSON. If the data came from Python, <code>json.dumps(data)</code> writes it correctly in the first place.</p>

      <h2>Example</h2>
      <p>This has five mistakes. The ZIP code becomes text, because a JSON number can’t start with 0.</p>
      <Example
        before={"{\n  // new customer\n  name: 'Ada Park',\n  \"zip\": 02134,\n  \"tags\": [\"gift\", \"rush\",]\n}"}
        after={'{\n\n  "name": "Ada Park",\n  "zip": "02134",\n  "tags": ["gift", "rush"]\n}'}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t bring back data that was cut off. It closes the open brackets, so you can read what’s left.</li>
        <li>Some mistakes have more than one possible fix, such as a missing quote. Those changes are marked “Check”.</li>
        <li>Valid isn’t the same as correct. It doesn’t know which names or values your program expects.</li>
        <li>It stops at 100 MB, because the whole file is held in memory.</li>
      </ul>
      <p>Is the JSON fine, but hard to read? <Link href={toolPath("jsontable")}>Turn it into a table</Link>.</p>
    </ToolPage>
  );
}
