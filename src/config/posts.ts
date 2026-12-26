import type { ToolId } from "./tools";

export interface PostInfo {
  slug: string;
  /** Shown as the page heading and on the share card. */
  title: string;
  /** For search results, when the heading is too long for one. */
  metaTitle?: string;
  /** For search results, the blog list, and the feed. */
  description: string;
  /** Year-month-day. Change `updated` only when the advice itself changes. */
  published: string;
  updated?: string;
  /** The tools the article leads to, most useful first. Those pages link back. */
  tools: ToolId[];
  /** The example on the share card. */
  card: { was: string; now: string };
}

/** Newest first. Each has a page in src/app/blog/<slug>/page.tsx. */
export const posts = [
  {
    slug: "open-csv-in-excel-without-changing-data",
    title: "How to open a CSV in Excel without changing your data",
    description:
      "Double-clicking a CSV lets Excel guess at zeros, long numbers, dates, and accents. Three ways to open it safely, and how to save it again.",
    published: "2026-12-25",
    tools: ["zeros", "encoding", "dates"],
    card: { was: "2134, 4-Mar", now: "02134, 3-4" },
  },
  {
    slug: "excel-csv-one-column",
    title: "Why Excel puts a whole CSV in one column",
    metaTitle: "CSV opens in one column in Excel: why, and how to fix it",
    description:
      "Your CSV uses commas and your computer expects semicolons, or the other way around. How to split the columns now and stop it from happening again.",
    published: "2026-12-25",
    tools: ["zeros", "columns", "merge"],
    card: { was: "id,name,city", now: "id | name | city" },
  },
  {
    slug: "unexpected-token-json-error",
    title: "“Unexpected token” in JSON: what each error message means",
    metaTitle: "Unexpected token in JSON: what each error means",
    description:
      "What JSON.parse and Python errors really point to, from “Unexpected token '<'” to “Unexpected end of JSON input”, and the fix for each.",
    published: "2026-12-25",
    tools: ["json", "jsontable"],
    card: { was: "{'zip': 02134,}", now: '{"zip": "02134"}' },
  },
  {
    slug: "stop-excel-changing-text-to-dates",
    title: "How to stop Excel from turning text into dates",
    description:
      "Sizes like 3-4 and codes like MAR1 become dates when Excel opens them. The setting that helps, what it misses, and how to recover the values.",
    published: "2026-12-25",
    tools: ["zeros", "dates"],
    card: { was: "1-Mar", now: "MAR1" },
  },
  {
    slug: "excel-row-limit",
    title: "Excel’s row limit, and what happens to a bigger CSV",
    metaTitle: "Excel row limit: 1,048,576 rows, and what to do past it",
    description:
      "Excel stops at 1,048,576 rows and Google Sheets at 20 million cells. How to tell if rows are missing, and four ways to work with a bigger file.",
    published: "2026-12-25",
    tools: ["split", "columns", "duplicates"],
    card: { was: "1,048,576 rows", now: "every row" },
  },
  {
    slug: "csv-utf-8-vs-csv-in-excel",
    title: "CSV or CSV UTF-8 in Excel: which one to choose",
    metaTitle: "CSV vs. CSV UTF-8 in Excel: which one to choose",
    description:
      "Excel offers several kinds of CSV. What CSV UTF-8 changes, why the plain one can turn letters into question marks, and when a program rejects it.",
    published: "2026-12-25",
    tools: ["encoding", "shopify"],
    card: { was: "JosÃ©", now: "José" },
  },
  {
    slug: "is-it-safe-to-upload-csv-files",
    title: "Is it safe to upload a CSV to an online converter?",
    metaTitle: "Is it safe to upload a CSV to an online converter?",
    description:
      "What happens to a file after you upload it, five questions to ask first, and how to check in a minute if a site sends your data anywhere.",
    published: "2026-12-25",
    tools: ["split", "duplicates", "jsontable"],
    card: { was: "customers.csv sent", now: "0 files sent" },
  },
  {
    slug: "edi-850-855-856-810-explained",
    title: "EDI 850, 855, 856, and 810: how one order moves through EDI",
    metaTitle: "EDI 850, 855, 856, and 810 explained with one order",
    description:
      "Follow one purchase order through EDI: the 850 order, 855 reply, 856 ship notice, and 810 invoice, plus where the 860 and 997 fit in.",
    published: "2026-12-25",
    tools: ["edi850", "edi855", "edi856", "edi810", "edi997"],
    card: { was: "BEG*00*SA*PO-48213", now: "Order PO-48213" },
  },
] as const satisfies PostInfo[];

export type PostSlug = (typeof posts)[number]["slug"];
export const postList: readonly PostInfo[] = posts;
export const postPath = (slug: string) => `/blog/${slug}`;
export const postsFor = (tool: ToolId) => postList.filter((post) => post.tools.includes(tool));
