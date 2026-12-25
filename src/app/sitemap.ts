import type { MetadataRoute } from "next";
import { site } from "@/config/site";
import { toolList } from "@/config/tools";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...toolList.map((tool) => `/${tool.slug}`), "/recipes", "/pricing", "/privacy"].map((path) => ({ url: `${site.url}${path}` }));
}
