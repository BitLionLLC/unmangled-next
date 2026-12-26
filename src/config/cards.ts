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
  lookup: { was: "00412, 3 sold", now: "00412, 3 sold, 19.90" },
  dates: { was: "25/01/2026", now: "2026-01-25" },
  numbers: { was: "$1,200.00", now: "1200.00" },
  template: { was: "E-mail, Tel", now: "Email, Phone" },
  mask: { was: "ada@example.com", now: "person1@example.com" },
  shopify: { was: "canvas tote, $24.00", now: "canvas-tote, 24.00" },
  json: { was: "{name: 'Ada',}", now: '{"name": "Ada"}' },
  jsontable: { was: "[object Object]", now: "customer.city: Boston" },
  xml: { was: "<name>Desk lamp</name>", now: "name: Desk lamp" },
  base64: { was: "JVBERi0xLjcK…", now: "invoice.pdf" },
  bank: { was: "<TRNAMT>-64.18", now: "Corner Market, -64.18" },
  edi850: { was: "PO1*1*24*EA*9.95", now: "24 each at 9.95" },
  edi855: { was: "ACK*IQ*20*EA", now: "20 of 24 accepted" },
  edi856: { was: "MAN*GM*0010036…", now: "Carton 1: 10 lamps" },
  edi997: { was: "AK4*3*355*7", now: "Value 3: code not allowed" },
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
