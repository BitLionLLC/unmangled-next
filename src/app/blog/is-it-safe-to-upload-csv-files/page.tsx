import Link from "next/link";
import { postMetadata, PostPage } from "@/components/PostPage";
import { site } from "@/config/site";

const slug = "is-it-safe-to-upload-csv-files";
export const metadata = postMetadata(slug);

export default function Page() {
  return (
    <PostPage slug={slug}>
      <p>
        It depends on what’s in the file and who runs the site. For public or made-up data, the risk is small. For customer lists, orders,
        salaries, or health information, don’t upload the file unless your company has approved that service.
      </p>
      <p>
        We make file tools that don’t upload anything, so we have a side in this. Everything below can be checked without taking our word for it,
        and it applies to {site.name} too.
      </p>

      <h2>What happens when you upload a file</h2>
      <p>
        A converter that works on a server needs a full copy of your file. That copy travels to a computer you don’t control. It may be deleted a minute
        later, or it may stay in a temporary folder, a backup, or an error log. From the outside, you can’t tell which.
      </p>
      <p>
        Most of these sites are honest, and an upload doesn’t mean something bad will happen. But you’re relying on their promise and on their
        security. If the file has personal data about other people, the decision may not be yours alone. Privacy laws such as the GDPR
        and many customer contracts have rules about passing that data on.
      </p>

      <h2>Five questions to ask first</h2>
      <ol>
        <li><strong>Would it matter if this file became public?</strong> If not, use whatever is convenient.</li>
        <li><strong>Who runs the site?</strong> Look for a company name and a privacy policy that mentions files, not only cookies.</li>
        <li><strong>How long are files kept?</strong> “Deleted after one hour” is an answer. “We take security seriously” isn’t.</li>
        <li><strong>How does the site earn money?</strong> A free site full of ads also loads scripts from many other companies on the page where you open your file.</li>
        <li><strong>Does it need the whole file?</strong> Often you can test with ten made-up rows first.</li>
      </ol>

      <h2>How to check if a site uploads your file</h2>
      <p>Some converters do all the work inside your browser, so nothing is sent. Many say so. Here’s how to see if it’s true, using a file with made-up data:</p>
      <h3>The one-minute test</h3>
      <ol>
        <li>Open the converter’s page and let it finish loading.</li>
        <li>Turn off your Wi-Fi, or unplug the network cable.</li>
        <li>Choose the test file and convert it.</li>
      </ol>
      <p>
        If you get a result, the work was done on your device. If you get an error, the site probably needs its server, though some
        pages only fail because they load a missing piece late.
      </p>
      <h3>The closer look</h3>
      <p>Passing the first test doesn’t prove that nothing is sent once you’re online again. This does more:</p>
      <ol>
        <li>With the network on, press F12 to open the developer tools (Option + Command + I on a Mac), and choose <strong>Network</strong>.</li>
        <li>Convert the test file.</li>
        <li>Look at the requests that appear. An upload shows up as a <strong>POST</strong> or <strong>PUT</strong>, and its size is close to the size of your file.</li>
      </ol>

      <h2>Safer ways to get the job done</h2>
      <ul>
        <li><strong>Use what’s already on your computer.</strong> Excel can convert, split columns, and remove duplicates.</li>
        <li><strong>Take out the sensitive columns first.</strong> A date problem can be solved without the names and email addresses.</li>
        <li><strong>Use a tool that works in the browser</strong>, and check it as described above.</li>
        <li><strong>Ask your IT team.</strong> They may already have an approved service.</li>
      </ul>

      <h2>How {site.name} works</h2>
      <p>
        The page reads your file on your device. The part that does the work isn’t allowed to use the network, and your browser enforces that. There are no ads or
        tracking scripts. The one exception is something you choose: if a Pro subscriber saves a recipe, its settings and the names of columns and sheets they
        use are stored with their license. The rows never are. The <Link href="/privacy">privacy page</Link> has the details and the steps to
        check them.
      </p>
    </PostPage>
  );
}
