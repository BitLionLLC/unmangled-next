import Link from "next/link";
import { EncodingTool } from "@/components/tool/EncodingTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("encoding");

export default function Page() {
  return (
    <ToolPage id="encoding" tool={<EncodingTool />}>
      <h2>The short answer</h2>
      <p>
        The file was saved with one text encoding and opened with another, so accented letters turned into pairs such as
        Ã©. If you see Ã© or â€™, the original letters can be restored; if you see �, those letters are gone from this copy.
      </p>

      <h2>Why it happens</h2>
      <p>
        A file stores letters as numbers, and an encoding says which number means which letter. A CSV has no reliable place
        to record its encoding, so each program guesses:
      </p>
      <ul>
        <li><strong>Ã©, Ã¼, â€™:</strong> UTF-8 text was read as Windows-1252, an older Western European encoding. Each letter shows up as two or three.</li>
        <li><strong>�:</strong> the opposite mistake. Older text was read as UTF-8, and the program put � wherever a letter made no sense. If the file is then saved, the letter is lost.</li>
        <li><strong>ï»¿ before the first heading:</strong> a UTF-8 marker that the program didn’t recognize.</li>
        <li><strong>Garbled twice:</strong> each time a file is opened wrongly and saved again, the damage grows. ÃƒÂ© is an é that went through it twice.</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <h3>In Excel</h3>
      <ol>
        <li>Don’t open the CSV by double-clicking it. Start with an empty workbook.</li>
        <li>On the Data tab, choose the option to get data from a text or CSV file, and pick your file.</li>
        <li>Under File Origin, try “65001: Unicode (UTF-8)”. If the letters look wrong, try “1252: Western European (Windows)”.</li>
        <li>When the preview looks right, load the data. Save it as “CSV UTF-8”.</li>
      </ol>
      <h3>In Google Sheets</h3>
      <ol>
        <li>Import the file. Sheets has no encoding setting, but it reads UTF-8 correctly.</li>
        <li>If Ã© is stored in the file itself, use Find and replace for each pair, such as Ã© to é.</li>
        <li>Download the sheet as a CSV, which is saved as UTF-8.</li>
      </ol>
      <p>
        Both programs can also <Link href={toolPath("zeros")}>drop leading zeros</Link> along the way, so check your ID columns.
      </p>

      <h2>Example</h2>
      <p>The accents, the curly apostrophe, and the dash all come back. The plain row isn’t touched.</p>
      <Example
        before={"id,name,note\n1,ZoÃ« Brandt,Itâ€™s a gift\n2,Ada Park,Call first\n3,JosÃ© Ruiz,9â€“5 only"}
        after={"id,name,note\n1,Zoë Brandt,It’s a gift\n2,Ada Park,Call first\n3,José Ruiz,9–5 only"}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It can’t bring back a letter that has become � or a plain question mark. Go back to the file as it was first exported.</li>
        <li>For files that aren’t UTF-8, nothing in the file proves which encoding is right. The tool makes a best guess, shows you the alternatives, and asks you to check.</li>
        <li>It repairs the common mix-up between UTF-8 and Windows-1252. Text garbled through other encodings, such as Russian or Japanese ones, may stay as it is.</li>
        <li>It changes one odd-looking pair only when the pattern is clear, so a rare garbled letter can be left behind. Check the preview.</li>
      </ul>
    </ToolPage>
  );
}
