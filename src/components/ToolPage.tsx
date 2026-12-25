import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { site } from "@/config/site";
import { type ToolId, toolPath, tools } from "@/config/tools";

export function toolMetadata(id: ToolId): Metadata {
  const { metaTitle, metaDescription } = tools[id];
  return {
    title: metaTitle,
    description: metaDescription,
    alternates: { canonical: toolPath(id) },
    openGraph: { title: metaTitle, description: metaDescription, url: toolPath(id), siteName: site.name, type: "website" },
  };
}

/** The layout every problem page shares: tool first, then the explanation. */
export function ToolPage({ id, tool, children }: { id: ToolId; tool: ReactNode; children: ReactNode }) {
  const info = tools[id];
  const url = `${site.url}${toolPath(id)}`;
  const structured = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: `${site.name}: ${info.short}`,
      url,
      description: info.metaDescription,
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
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "All tools", item: site.url },
        { "@type": "ListItem", position: 2, name: info.problem, item: url },
      ],
    },
  ];
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replaceAll("<", "\\u003c") }}
      />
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
