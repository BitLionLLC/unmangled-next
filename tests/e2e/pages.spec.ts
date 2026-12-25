import AxeBuilder from "@axe-core/playwright";
import { test as plain } from "@playwright/test";
import { toolList, toolPath } from "@/config/tools";
import { diagnosis, expect, openTool, test } from "./guard";

const tools = toolList.map(({ id }) => toolPath(id));
const pages = ["/", ...tools, "/pricing", "/privacy"];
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
      await page.getByRole("button", { name: /^Download all/ }).click();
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
  for (const path of tools) expect(sitemap).toContain(`https://unmangled.com${path}<`);
});
