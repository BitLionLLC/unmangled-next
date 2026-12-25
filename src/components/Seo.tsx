import Link from "next/link";

/** Structured data for search engines. Browsers don't run it, so the script policy doesn't cover it. */
export function JsonLd({ data }: { data: object[] }) {
  const json = JSON.stringify(data.map((item) => ({ "@context": "https://schema.org", ...item })));
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json.replaceAll("<", "\\u003c") }} />;
}

/** The way back up. The page itself isn't in the list, because its heading follows. */
export function Breadcrumbs({ trail }: { trail: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap gap-x-2">
        {trail.map(({ name, path }) => (
          <li key={path} className="flex items-center gap-x-2 text-quiet">
            <Link href={path} className="inline-flex min-h-8 items-center">{name}</Link>
            <span aria-hidden="true">/</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
