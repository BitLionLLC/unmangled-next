import { posts } from "./posts";
import { site } from "./site";
import { type ToolId, toolList } from "./tools";

/** What a share card shows: a heading, and a value before and after. */
export interface Card {
  title: string;
  was: string;
  now: string;
}

const toolExamples: Record<ToolId, { was: string; now: string }> = {
  split: { was: "3,000,000 rows", now: "60 files of 50,000" },
  zeros: { was: "2134", now: "02134" },
  encoding: { was: "ZoÃ«, itâ€™s", now: "Zoë, it’s" },
  duplicates: { was: "sam@example.com ×3", now: "sam@example.com" },
  columns: { was: "2,Lee, Sam,Denver", now: '2,"Lee, Sam",Denver' },
  merge: { was: "email, E-mail, EMAIL", now: "email" },
  compare: { was: "19.90", now: "21.90" },
  dates: { was: "25/01/2026", now: "2026-01-25" },
  shopify: { was: "canvas tote, $24.00", now: "canvas-tote, 24.00" },
  json: { was: "{name: 'Ada',}", now: '{"name": "Ada"}' },
  jsontable: { was: "[object Object]", now: "customer.city: Boston" },
  xml: { was: "<name>Desk lamp</name>", now: "name: Desk lamp" },
  base64: { was: "JVBERi0xLjcK…", now: "invoice.pdf" },
  edi850: { was: "PO1*1*24*EA*9.95", now: "24 each at 9.95" },
  edi810: { was: "TDS*30944", now: "Total 309.44" },
};

const pageCards = {
  home: { title: "Fix your file without uploading it", was: "2134", now: "02134" },
  blog: { title: "Plain answers about broken data files", was: "ZoÃ«", now: "Zoë" },
  recipes: { title: "Fix a file once, then run the same steps again", was: "every Monday, by hand", now: "one recipe" },
  pricing: { title: "Checking is free. Pay only for bigger jobs", was: "a yearly contract", now: `$${site.pass.priceUsd} for ${site.pass.hours} hours` },
  privacy: { title: "Your file stays on your device", was: "upload", now: "0 files sent" },
  about: { title: "Write to the person who makes it", was: "a support queue", now: "the developer" },
} satisfies Record<string, Card>;

/** By name. Each becomes /share/<name>.png when the site is built. */
export const cards: Record<string, Card> = {
  ...pageCards,
  // The card font has no � character.
  ...Object.fromEntries(toolList.map((tool) => [tool.slug, { title: tool.problem.replace(" or �", ""), ...toolExamples[tool.id] }])),
  ...Object.fromEntries(posts.map((post) => [`blog-${post.slug}`, { title: post.title, ...post.card }])),
};
