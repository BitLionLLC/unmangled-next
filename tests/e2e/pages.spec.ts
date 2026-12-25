import AxeBuilder from "@axe-core/playwright";
import { test as plain } from "@playwright/test";
import { cards } from "@/config/cards";
import { postList, postPath } from "@/config/posts";
import { toolGroups, toolList, toolPath } from "@/config/tools";
import { diagnosis, expect, openTool, test } from "./guard";

const tools = toolList.map(({ id }) => toolPath(id));
const posts = postList.map(({ slug }) => postPath(slug));
const pages = ["/", ...tools, "/blog", ...posts, "/recipes", "/pricing", "/privacy", "/about"];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

for (const colorScheme of ["light", "dark"] as const)
  test(`meets automated WCAG 2.2 AA checks in ${colorScheme} mode`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme });
    const check = async (label: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`), label).toEqual([]);
    };
    for (const path of pages) {
      await page.goto(path);
      await check(path);
    }
    for (const path of tools) {
      await openTool(page, path);
      await page.getByRole("button", { name: "Try sample data" }).click();
      await expect(diagnosis(page)).toBeVisible();
      await check(`${path} with a file`);
      // The dates tool waits for an answer before it offers a download.
      if (path === toolPath("dates")) await page.getByLabel(/^Day first/).check();
      await page.getByRole("button", { name: /^Download / }).click();
      await expect(page.getByTestId("summary")).toBeVisible();
      await check(`${path} after download`);
    }
  });

test("nothing is wider than the screen", async ({ page }) => {
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of pages) {
    await page.goto(path);
    expect(await fits(), path).toBe(true);
  }
  for (const path of tools) {
    await openTool(page, path);
    await page.getByRole("button", { name: "Try sample data" }).click();
    await expect(diagnosis(page)).toBeVisible();
    expect(await fits(), `${path} with a file`).toBe(true);
  }
});

plain("each problem page answers in two sentences, is linked from others, and has its own wording", async ({ request }) => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, "'");
  const phrases = new Map<string, Set<string>>();
  const linked = new Set<string>();
  for (const path of tools) {
    const html = await (await request.get(path)).text();
    const article = /<article class="article">([\s\S]*?)<\/article>/.exec(html)![1];
    const answer = plainText(/The short answer<\/h2>([\s\S]*?)<h2/.exec(article)![1]);
    expect(answer.match(/[.!?](?=\s|$)/g), `${path}: ${answer}`).toHaveLength(2);
    for (const [, slug] of article.matchAll(/href="(\/[a-z0-9-]+)"/g)) if (slug !== path) linked.add(slug);
    const words = plainText(article).toLowerCase().match(/\w+/g)!;
    phrases.set(path, new Set(words.slice(4).map((_, i) => words.slice(i, i + 5).join(" "))));
  }
  expect(tools.filter((path) => !linked.has(path))).toEqual([]);
  for (const [a, ours] of phrases)
    for (const [b, theirs] of phrases)
      if (a < b) expect([...ours].filter((phrase) => theirs.has(phrase)).length / Math.min(ours.size, theirs.size), `${a} and ${b}`).toBeLessThan(0.2);
  // The home page leads to every tool.
  expect(toolGroups.flatMap((group) => group.tools).sort()).toEqual(toolList.map(({ id }) => id).sort());
});

plain("pages are complete without JavaScript, with unique titles and canonical links", async ({ request }) => {
  const titles = new Set<string>();
  for (const path of pages) {
    const html = await (await request.get(path)).text();
    const visible = html.replace(/<script[\s\S]*?<\/script>/g, "");
    titles.add(/<title>([^<]+)/.exec(visible)![1]);
    expect(/rel="canonical" href="([^"]+)"/.exec(visible)?.[1]).toBe(`https://unmangled.com${path === "/" ? "" : path}`);
    if (!tools.includes(path)) continue;
    for (const heading of ["The short answer", "Why it happens", "How to fix it by hand", "Example", "What this tool can’t do", "Related problems"])
      expect(visible, `${path}: ${heading}`).toContain(heading);
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(data.map((d: { "@type": string }) => d["@type"])).toEqual(["WebApplication", "BreadcrumbList"]);
  }
  expect(titles.size).toBe(pages.length);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const path of pages.slice(1)) expect(sitemap).toContain(`https://unmangled.com${path}<`);
});

plain("every page has its own description and a share picture that exists", async ({ request }) => {
  const descriptions = new Set<string>();
  const pictures = new Set<string>();
  for (const path of pages) {
    const html = await (await request.get(path)).text();
    const meta = (name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1] ?? "";
    const plainLength = (text: string) => text.replace(/&#?\w+;/g, "'").length;
    expect(plainLength(meta("description")), `${path} description`).toBeGreaterThan(60);
    expect(plainLength(meta("description")), `${path} description`).toBeLessThanOrEqual(160);
    expect(plainLength(/<title>([^<]+)/.exec(html)![1]), `${path} title`).toBeLessThanOrEqual(65);
    expect(html.match(/<h1[ >]/g), path).toHaveLength(1);
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect(meta("og:type")).toBe(posts.includes(path) ? "article" : "website");
    expect(meta("og:url")).toBe(`https://unmangled.com${path === "/" ? "" : path}`);
    descriptions.add(meta("description"));
    pictures.add(meta("og:image"));
  }
  expect(descriptions.size).toBe(pages.length);
  expect([...pictures].sort()).toEqual(Object.keys(cards).map((name) => `https://unmangled.com/share/${name}.png`).sort());
  for (const picture of pictures) {
    const response = await request.get(new URL(picture).pathname);
    expect(response.headers()["content-type"], picture).toBe("image/png");
    const png = await response.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], picture).toEqual([1200, 630]);
  }
});

plain("links between pages work, and every article is reachable from a tool", async ({ request }) => {
  const seen = new Set<string>();
  const fromTools = new Set<string>();
  for (const path of pages) {
    const html = await (await request.get(path)).text();
    for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#]*)/g)) {
      seen.add(href);
      if (tools.includes(path)) fromTools.add(href);
    }
  }
  for (const href of seen) expect((await request.get(href)).status(), href).toBe(200);
  expect(posts.filter((path) => !fromTools.has(path))).toEqual([]);
  const feed = await (await request.get("/blog/feed.xml")).text();
  for (const path of posts) expect(feed).toContain(`<link>https://unmangled.com${path}</link>`);
});

test("the footer names the owner, with the current year even if the build is older", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2031-06-01T12:00:00Z"));
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("© 2031 BitLion, LLC");
  await expect(footer.getByRole("link", { name: "BitLion, LLC" })).toHaveAttribute("href", "https://www.thebitlion.com");
});
