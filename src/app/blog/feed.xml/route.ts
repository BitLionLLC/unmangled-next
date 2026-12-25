import { postList, postPath } from "@/config/posts";
import { site } from "@/config/site";

export const dynamic = "force-static";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function GET() {
  const items = postList.map(({ slug, title, description, published }) => {
    const url = `${site.url}${postPath(slug)}`;
    return `<item><title>${escape(title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(published).toUTCString()}</pubDate><description>${escape(description)}</description></item>`;
  });
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${site.name} blog</title>
<link>${site.url}/blog</link>
<description>Plain answers about broken CSV, Excel, JSON, and EDI files.</description>
<language>en-us</language>
<atom:link href="${site.url}/blog/feed.xml" rel="self" type="application/rss+xml"/>
${items.join("\n")}
</channel></rss>
`;
  return new Response(feed, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
