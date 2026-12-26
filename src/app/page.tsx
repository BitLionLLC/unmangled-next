import Link from "next/link";
import { JsonLd } from "@/components/Seo";
import { AnyFile } from "@/components/tool/AnyFile";
import { postList, postPath } from "@/config/posts";
import { site } from "@/config/site";
import { toolGroups, toolPath, tools } from "@/config/tools";
import { formatCount } from "@/lib/format";
import { organization, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Fix broken CSV, JSON, XML, and EDI files",
  description:
    "Repair CSV, JSON, XML, and EDI files in your browser, with no upload. Keep leading zeros, fix strange characters, remove duplicates, and split big files.",
  path: "/",
  card: "home",
});

const structured = [
  { "@type": "WebSite", name: site.name, url: site.url, description: site.promise, inLanguage: "en", publisher: { "@id": organization["@id"] } },
  organization,
];

const answers = [
  {
    q: "Are my files uploaded?",
    a: "No. The page reads the file on your own device, and the part that does the work is blocked from using the network. You can turn off your Wi-Fi after the page has loaded, and everything still works.",
  },
  {
    q: "Do I need to install anything or sign up?",
    a: "No. The tools run in a current web browser on Windows, Mac, Linux, or a Chromebook. There’s no account.",
  },
  {
    q: "Which files can I open?",
    a: "CSV and other text tables separated by commas, semicolons, tabs, or pipes. Also JSON and JSON Lines, XML, Base64 text, OFX, QFX, and QBO bank files, and X12 EDI 850, 855, 856, 810, and 997 documents. Excel workbooks (.xlsx) open too, one sheet at a time. Zeros that Excel already dropped can’t come back from a workbook, so use the original CSV for those.",
  },
  {
    q: "Will it change something without telling me?",
    a: "You see the problem and a preview before you download, and your original file is never touched. When a value could mean two things, such as the date 03/04/2026, it’s flagged for you to check.",
  },
];

const [headline, ...rest] = site.promise.split(/(?<=\.)\s/);

export default function Home() {
  return (
    <>
      <JsonLd data={structured} />
      <div className="grid items-center gap-8 pt-2 pb-14 md:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="text-4xl sm:text-5xl">{headline}</h1>
          <p className="mt-4 max-w-[46ch] text-xl text-quiet">
            Drop in a broken data file, see what’s wrong in plain English, and download a repaired copy. {rest.join(" ")}
          </p>
        </div>
        <div className="min-w-0 md:order-last md:col-span-2">
          <AnyFile />
          <noscript>
            <p className="mt-4 border-l-4 border-care bg-care-bg px-3 py-2 text-care">Checking a file needs JavaScript, because it happens on your device instead of a server.</p>
          </noscript>
        </div>
        <table className="grid-table bg-sheet text-lg!">
          <caption className="mb-2 text-left font-sans text-base text-quiet">What Excel did, and what the file said</caption>
          <thead>
            <tr><th scope="col">Column</th><th scope="col">Excel</th><th scope="col">Original</th></tr>
          </thead>
          <tbody>
            {[["zip", "2134", "02134"], ["sku", "412", "00412"], ["size", "4-Mar", "3-4"]].map(([name, was, now]) => (
              <tr key={name}>
                <td>{name}</td>
                <td><del className="was">{was}</del></td>
                <td><ins className="now no-underline">{now}</ins></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 id="tools" className="scroll-mt-6 text-2xl">Or choose the problem yourself</h2>
      {toolGroups.map((group) => (
        <section key={group.name} className="mt-6">
          <h3 className="mb-3 text-xl">{group.name}</h3>
          <ul className="divide-y divide-rule rounded-lg border border-edge bg-sheet">
            {group.tools.map((id) => (
              <li key={id} className="relative px-5 py-5 hover:bg-now-bg sm:px-6">
                <h4 className="text-xl">
                  <Link href={toolPath(id)} className="after:absolute after:inset-0">{tools[id].problem}</Link>
                </h4>
                <p className="mt-1 max-w-[68ch] text-quiet">{tools[id].summary}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="mt-8 max-w-[68ch]">
        Checking and previewing are free for a file of any size. Downloads are free up to {formatCount(site.freeRows)} rows,
        with no account. Fixing JSON and decoding Base64 are always free. To fix several files at once, or do the same
        steps every week, <Link href="/pricing">see the pass and Pro</Link>. <Link href="/privacy">See how to confirm that nothing is uploaded</Link>.
      </p>
      <div className="article">
        <h2>How it works</h2>
        <ol>
          <li><strong>Drop in your file</strong> at the top of this page, and the right tool opens with it. You can also choose the problem from the list. Each tool has sample data to try.</li>
          <li><strong>See what’s wrong.</strong> The check names the exact rows, columns, or lines, and explains them without jargon.</li>
          <li><strong>Preview the fix</strong> with the old and new values next to each other, and change the settings if you need to.</li>
          <li><strong>Download a new copy</strong> with a summary of what changed.</li>
        </ol>
        <h2>Common questions</h2>
        {answers.map(({ q, a }) => (
          <section key={q}>
            <h3>{q}</h3>
            <p>{a}</p>
          </section>
        ))}
        <h2>From the blog</h2>
        <ul>
          {postList.slice(0, 5).map(({ slug, title }) => (
            <li key={slug}><Link href={postPath(slug)}>{title}</Link></li>
          ))}
        </ul>
        <p><Link href="/blog">See all articles</Link></p>
      </div>
    </>
  );
}
