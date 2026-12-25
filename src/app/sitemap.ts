import type { MetadataRoute } from "next";
import { postList, postPath } from "@/config/posts";
import { site } from "@/config/site";
import { toolList } from "@/config/tools";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["/", ...toolList.map((tool) => `/${tool.slug}`), "/blog", "/recipes", "/pricing", "/privacy", "/about"];
  return [
    ...pages.map((path) => ({ url: `${site.url}${path}` })),
    // Only articles have a date. Search engines stop trusting dates that change with every build.
    ...postList.map(({ slug, published, updated }) => ({ url: `${site.url}${postPath(slug)}`, lastModified: updated ?? published })),
  ];
}
