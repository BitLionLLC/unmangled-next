import type { Metadata } from "next";
import { cards } from "@/config/cards";
import { site } from "@/config/site";

/** Search results cut titles off at about this many characters. */
const TITLE_ROOM = 62;

export const cardSize = { width: 1200, height: 630 };
export const cardUrl = (card: string) => `${site.url}/share/${card}.png`;

interface PageSeo {
  title: string;
  description: string;
  path: string;
  /** A name from src/config/cards.ts. */
  card: string;
  /** Set for articles only. */
  published?: string;
  updated?: string;
}

/** Everything search engines and link previews read, for one page. */
export function pageMetadata({ title, description, path, card, published, updated }: PageSeo): Metadata {
  const withName = `${title} | ${site.name}`;
  const image = { url: cardUrl(card), ...cardSize, type: "image/png", alt: `${cards[card].title}. ${site.name}.` };
  const shared = { title, description, url: path, siteName: site.name, locale: "en_US", images: [image] };
  return {
    title: { absolute: withName.length <= TITLE_ROOM ? withName : title },
    description,
    alternates: { canonical: path, types: { "application/rss+xml": [{ url: "/blog/feed.xml", title: `${site.name} blog` }] } },
    openGraph: published
      ? { ...shared, type: "article", publishedTime: published, modifiedTime: updated ?? published }
      : { ...shared, type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

const organizationId = `${site.url}/#organization`;

export const organization = {
  "@type": "Organization",
  "@id": organizationId,
  name: site.name,
  url: site.url,
  logo: { "@type": "ImageObject", url: `${site.url}/icon-512.png`, width: 512, height: 512 },
};

export const breadcrumbs = (trail: { name: string; path: string }[]) => ({
  "@type": "BreadcrumbList",
  itemListElement: trail.map(({ name, path }, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: `${site.url}${path === "/" ? "" : path}`,
  })),
});
