import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@/config/site";
import { toolGroups, toolPath, tools } from "@/config/tools";
import { formatCount } from "@/lib/format";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const [headline, ...rest] = site.promise.split(/(?<=\.)\s/);

export default function Home() {
  return (
    <>
      <div className="grid items-center gap-10 pt-4 pb-14 md:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="text-4xl sm:text-5xl">{headline}</h1>
          <p className="mt-4 max-w-[46ch] text-xl text-quiet">
            Drop in a broken data file, see what’s wrong in plain English, and download a repaired copy. {rest.join(" ")}
          </p>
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
      <h2 id="tools" className="scroll-mt-6 text-2xl">What’s wrong with your file?</h2>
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
    </>
  );
}
