import Link from "next/link";
import { Edi997Tool } from "@/components/tool/EdiTool";
import { Example, toolMetadata, ToolPage } from "@/components/ToolPage";
import { toolPath } from "@/config/tools";

export const metadata = toolMetadata("edi997");

export default function Page() {
  return (
    <ToolPage id="edi997" tool={<Edi997Tool />}>
      <h2>The short answer</h2>
      <p>
        A 997 tells you if your partner’s system could process what you sent: <code>AK5*A</code> means a document was accepted, and <code>AK5*R</code>{" "}
        means it was rejected. The <code>AK3</code> and <code>AK4</code> lines above a rejection point to the segment and value that caused it.
      </p>

      <h2>Why it happens</h2>
      <p>
        Every file you send is checked against the X12 rules, and often against your partner’s stricter ones, before anyone looks at it. If a value fails, the
        whole document is usually dropped, even when the rest is perfect. Frequent causes are:
      </p>
      <ul>
        <li>a unit or code that your partner doesn’t use, such as <code>EACH</code> where they expect <code>EA</code></li>
        <li>a blank field that they require</li>
        <li>a name or address that’s longer than the limit</li>
        <li>a segment count on SE that’s wrong after someone edited the file</li>
      </ul>

      <h2>How to fix it by hand</h2>
      <ol>
        <li>Find <code>AK9</code>, near the end. Its letter is the result for everything: <code>A</code> all accepted, <code>P</code> some, <code>R</code> none.</li>
        <li>If it isn’t A, look for each <code>AK5</code> with an R. The AK2 above it has the control number of the document.</li>
        <li>Open the file you sent, and find the ST line with that control number.</li>
        <li>AK3 gives a segment name and a position. Count down from ST, which is number 1.</li>
        <li>The first value of AK4 says which value in that segment is wrong. If there’s a fourth, it’s a copy of what you sent.</li>
        <li>Correct it in the system that made the file, then send that document again with a new control number.</li>
      </ol>

      <h2>Example</h2>
      <Example
        beforeLabel="In the 997"
        afterLabel="In plain English"
        before={"AK2*810*0002~\nAK3*IT1*9**8~\nAK4*3*355*7*EACH~\nAK5*R*5~"}
        after={"Invoice with control number 0002:\nrejected\nSegment 9 is IT1. Its third value,\nEACH, isn’t an allowed code."}
      />

      <h2>What this tool can’t do</h2>
      <ul>
        <li>It reads the answer, not the file you sent, so it can’t jump to the mistake or repair it for you.</li>
        <li>An accepted document can still be turned down later for its content, such as a price nobody agreed to. That never shows up in a 997.</li>
        <li>Some systems reply for the group only. Then you know how many failed, but not which.</li>
        <li>It doesn’t cover the 999, the TA1, or the 824, which report errors in other ways.</li>
      </ul>
      <p>
        See the document as your partner did: open the <Link href={toolPath("edi810")}>invoice</Link>, <Link href={toolPath("edi856")}>ship notice</Link>, or{" "}
        <Link href={toolPath("edi850")}>order</Link> here.
      </p>
    </ToolPage>
  );
}
