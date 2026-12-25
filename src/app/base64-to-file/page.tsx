import Link from "next/link";
import { Base64Tool } from "@/components/tool/Base64Tool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("base64");

export default function Page() {
  return (
    <ToolPage id="base64" tool={<Base64Tool />}>
      <h2>The short answer</h2>
      <p>
        Base64 is a file written as plain letters and digits, so decoding it gives back the exact original. The hard part is knowing what
        kind of file it is, and the first few decoded bytes answer that.
      </p>

      <h2>Why it happens</h2>
      <p>Email, JSON, and XML can only carry text. To send a PDF or an image through them, a program turns it into Base64. You see it when:</p>
      <ul>
        <li>an API returns an invoice or shipping label inside a JSON field</li>
        <li>a database column or a log holds an attachment</li>
        <li>an email shows its source instead of the attached file</li>
        <li>a web page has an image written into it, starting with <code>data:image/png;base64,</code></li>
      </ul>
      <p>The start of the text is a good clue: <code>JVBERi0</code> is a PDF, <code>iVBORw0KGgo</code> a PNG image, <code>/9j/</code> a JPEG, and <code>UEsDB</code> a ZIP, Word, or Excel file.</p>

      <h2>How to fix it by hand</h2>
      <p>Save the text as <code>input.txt</code>, without any <code>data:…;base64,</code> at the start. Then run one of these:</p>
      <h3>On a Mac</h3>
      <p><code>base64 -d -i input.txt -o output.pdf</code></p>
      <h3>On Linux</h3>
      <p><code>base64 -d input.txt &gt; output.pdf</code></p>
      <h3>On Windows</h3>
      <p><code>certutil -decode input.txt output.pdf</code></p>
      <p>Change the ending of the output name to match the real type. Excel and Google Sheets have no built-in way to do this.</p>

      <h2>Example</h2>
      <p>This text holds a small CSV file:</p>
      <Example beforeLabel="Base64" afterLabel="Decoded file" before={"c2t1LHF0eQowMDQxMiw0CjAwMDg3LDIK"} after={"sku,qty\n00412,4\n00087,2"} />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>If the text was cut off, the end of the file is gone. An image may show its top half, and a PDF may not open.</li>
        <li>Base64 isn’t encryption, but the file inside can still be protected. A PDF with a password stays locked.</li>
        <li>PDF pages are drawn as pictures here. Rare fonts and some scanned images may look different than in your PDF reader. The download is exact.</li>
        <li>It can’t tell whether a file is safe. It warns about types that can run code, but it isn’t a virus scanner.</li>
        <li>It stops at 200 MB of Base64 text.</li>
      </ul>
      <p>Is the Base64 inside a JSON file that won’t open? <Link href={toolPath("json")}>Fix the JSON first</Link>, then copy the value here.</p>
    </ToolPage>
  );
}
