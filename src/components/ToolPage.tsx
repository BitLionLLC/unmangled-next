import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { postPath, postsFor } from "@/config/posts";
import { questions } from "@/config/questions";
import { site } from "@/config/site";
import { type ToolId, toolPath, tools } from "@/config/tools";
import { breadcrumbs, cardUrl, organization, pageMetadata } from "@/lib/seo";
import { Breadcrumbs, JsonLd } from "./Seo";

const home = [{ name: "All tools", path: "/" }];

export function toolMetadata(id: ToolId): Metadata {
  const { metaTitle, metaDescription, slug } = tools[id];
  return pageMetadata({ title: metaTitle, description: metaDescription, path: toolPath(id), card: slug });
}

/** The layout every problem page shares: tool first, then the explanation. */
export function ToolPage({ id, tool, children }: { id: ToolId; tool: ReactNode; children: ReactNode }) {
  const info = tools[id];
  const url = `${site.url}${toolPath(id)}`;
  const guides = postsFor(id);
  const structured = [
    {
      "@type": "WebApplication",
      name: `${site.name}: ${info.short}`,
      url,
      description: info.metaDescription,
      image: cardUrl(info.slug),
      publisher: organization,
      applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: site.currency,
        description: info.free ? "Free for files of any size this tool can open" : `Free check and preview, and downloads up to ${site.freeRows} rows`,
      },
    },
    breadcrumbs([...home, { name: info.problem, path: toolPath(id) }]),
  ];
  return (
    <>
      <JsonLd data={structured} />
      <Breadcrumbs trail={home} />
      <h1 className="max-w-[24ch] text-3xl sm:text-4xl">{info.problem}</h1>
      <p className="mt-3 mb-6 max-w-[60ch] text-lg text-quiet">{info.summary}</p>
      {tool}
      <noscript>
        <p className="mt-4 border-l-4 border-care bg-care-bg px-3 py-2 text-care">
          The tool above needs JavaScript, because it runs on your device instead of a server. The manual steps below work without it.
        </p>
      </noscript>
      <article className="article">
        {children}
        <h2>Common questions</h2>
        {questions[id].map(({ q, a }) => (
          <section key={q}>
            <h3>{q}</h3>
            <p>{a}</p>
          </section>
        ))}
        {guides.length > 0 && (
          <>
            <h2>Read more</h2>
            <ul>
              {guides.map(({ slug, title }) => (
                <li key={slug}><Link href={postPath(slug)}>{title}</Link></li>
              ))}
            </ul>
          </>
        )}
        <h2>Related problems</h2>
        <ul>
          {info.related.map((other) => (
            <li key={other}>
              <Link href={toolPath(other)}>{tools[other].problem}</Link>
            </li>
          ))}
        </ul>
      </article>
    </>
  );
}

export function Example({ before, after, beforeLabel = "Before", afterLabel = "After" }: { before: string; after: string; beforeLabel?: string; afterLabel?: string }) {
  return (
    <div className="my-4 grid gap-4 sm:grid-cols-2">
      {[[beforeLabel, before], [afterLabel, after]].map(([label, text]) => (
        <figure key={label} className="min-w-0">
          <figcaption className="mb-1 font-semibold">{label}</figcaption>
          <pre tabIndex={0} className="overflow-x-auto rounded-md border border-rule bg-sheet p-3 font-mono text-[0.9375rem]">{text}</pre>
        </figure>
      ))}
    </div>
  );
}
