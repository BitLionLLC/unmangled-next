import Link from "next/link";
import { Example } from "@/components/ToolPage";
import { Facts, postMetadata, PostPage } from "@/components/PostPage";
import { toolPath } from "@/config/tools";

const slug = "unexpected-token-json-error";
export const metadata = postMetadata(slug);

const C = ({ children }: { children: string }) => <code>{children}</code>;

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        “Unexpected token” means the parser met a character that JSON doesn’t allow at that spot. The character in the message is your best
        clue: <code>&lt;</code> means you received a web page, <code>&apos;</code> means single quotes, and <code>]</code> or{" "}
        <code>{"}"}</code> usually means a comma too many.
      </p>

      <h2>Look up your message</h2>
      <p>
        The JavaScript messages here come from Node.js 22, which shares its engine with Chrome and Edge. The Python ones come from version 3.9.
        Other versions and browsers word them differently, but the causes are the same.
      </p>
      <h3>JavaScript, Chrome, and Node.js</h3>
      <Facts
        label="JavaScript JSON errors and their causes"
        head={["Message", "Likely cause"]}
        rows={[
          [<C key="a">{"Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"}</C>, "The server sent an HTML page, not JSON"],
          [<C key="a">Unexpected end of JSON input</C>, "The text is empty or was cut off"],
          [<C key="a">{'"undefined" is not valid JSON'}</C>, "A variable had no value when it was parsed"],
          [<C key="a">{'"[object Object]" is not valid JSON'}</C>, "The value was already an object, so it doesn’t need parsing"],
          [<C key="a">Expected double-quoted property name in JSON</C>, "A comma after the last item of an object"],
          [<C key="a">{"Expected property name or '}' in JSON"}</C>, "Names without quotes, or in single or curly quotes"],
          [<C key="a">{"Expected ',' or '}' after property value in JSON"}</C>, "A missing comma, a missing bracket, or a comment"],
          [<C key="a">Unexpected number in JSON</C>, "A number that starts with 0, such as 02134"],
          [<C key="a">Bad control character in string literal in JSON</C>, "A real line break or tab inside a text value"],
          [<C key="a">Bad escaped character in JSON</C>, "A single backslash, often in a Windows path"],
          [<C key="a">Unexpected non-whitespace character after JSON</C>, "More than one JSON value, often JSON Lines"],
        ]}
      />
      <h3>Python</h3>
      <Facts
        label="Python JSON errors and their causes"
        head={["Message", "Likely cause"]}
        rows={[
          [<C key="a">Expecting value: line 1 column 1 (char 0)</C>, "The text is empty, or it’s HTML"],
          [<C key="a">Expecting property name enclosed in double quotes</C>, "Single quotes, or a comma after the last item"],
          [<C key="a">{"Expecting ',' delimiter"}</C>, "A missing comma, or a number that starts with 0"],
          [<C key="a">Extra data</C>, "More than one JSON value in the text"],
          [<C key="a">Invalid control character at</C>, "A real line break or tab inside a text value"],
          [<C key="a">{"Invalid \\escape"}</C>, "A single backslash, often in a Windows path"],
          [<C key="a">Unexpected UTF-8 BOM (decode using utf-8-sig)</C>, "An invisible marker at the start of the file"],
        ]}
      />

      <h2>The most common one: a web page instead of JSON</h2>
      <p>
        <code>{"Unexpected token '<'"}</code> is rarely a mistake in your JSON. The <code>&lt;</code> is the start of <code>{"<!DOCTYPE html>"}</code>. Your program
        asked for data and got a page, such as a “not found” page, a sign-in form, or an error from the server.
      </p>
      <ol>
        <li>Open your browser’s developer tools and choose <strong>Network</strong>.</li>
        <li>Repeat the action, and select the request that failed.</li>
        <li>Read the <strong>Response</strong> tab. The page nearly always says what’s wrong.</li>
        <li>Check the address and the status code. A 404 is a wrong address, and a 401 or a redirect means you aren’t signed in.</li>
      </ol>
      <p>In code, check the response before you parse it:</p>
      <pre tabIndex={0} className="my-4 overflow-x-auto rounded-md border border-rule bg-sheet p-3 font-mono text-[0.9375rem]">{`const response = await fetch(url);
if (!response.ok) throw new Error(\`Server answered \${response.status}\`);
const data = await response.json();`}</pre>

      <h2>Finding the spot</h2>
      <p>
        Many messages end with a position, such as <code>position 412 (line 18 column 5)</code>. That’s where the parser gave up, not always
        where the mistake is. For a missing comma, look at the end of the line before. For a quote that never closes, look further up.
      </p>
      <p>
        If the message has no line, paste the text into <Link href={toolPath("json")}>the JSON fixer</Link>. It shows the exact line and
        suggests a repair. The text stays on your device, which matters if it contains customer data or keys.
      </p>

      <h2>Mistakes that look fine</h2>
      <p>Some errors are hard to see because the text is normal in another language:</p>
      <Example
        before={"{\n  \"path\": \"C:\\new\",\n  \"active\": True,\n  \"zip\": 02134,\n}"}
        after={"{\n  \"path\": \"C:\\\\new\",\n  \"active\": true,\n  \"zip\": \"02134\"\n}"}
      />
      <p>
        The first one is sneaky. <code>\n</code> is a valid code for a line break, so <code>{'"C:\\new"'}</code> doesn’t cause an error. It
        quietly gives you the wrong path.
      </p>

      <h2>Don’t write JSON by hand</h2>
      <p>
        Most broken JSON was put together by joining pieces of text. Let the language write it: <code>JSON.stringify(data)</code> in JavaScript
        and <code>json.dumps(data)</code> in Python add the quotes, commas, and backslashes correctly.
      </p>
      <p>Is your JSON valid, but you need it in a spreadsheet? <Link href={toolPath("jsontable")}>Turn it into an Excel table</Link>.</p>
    </PostPage>
  );
}
