import { type BrowserContext, test as plain } from "@playwright/test";
import { postList, postPath } from "@/config/posts";
import { toolList, toolPath } from "@/config/tools";
import { CANARY, containsFileData, drop, diagnosis, expect, openTool, test, watch } from "./guard";

const PATH = "/csv-too-large-to-open";

// Contacts another site on purpose, so it can't run under the guard.
plain("the browser blocks requests to other sites and injected scripts", async ({ page }) => {
  await openTool(page, PATH);
  const outside = await page.evaluate(() => fetch("https://example.com/").then(() => "sent", () => "blocked"));
  expect(outside).toBe("blocked");
  const image = await page.evaluate(
    () => new Promise((done) => {
      const img = new Image();
      img.onload = () => done("sent");
      img.onerror = () => done("blocked");
      img.src = "https://example.com/pixel.png";
    }),
  );
  expect(image).toBe("blocked");
  const ran = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.head.append(script);
    return "injected" in window;
  });
  expect(ran).toBe(false);
});

test("the worker that reads files can't reach the network, not even this site", async ({ page }) => {
  await openTool(page, PATH);
  await drop(page, `${CANARY}.csv`, `a,b\n${CANARY},1\n`);
  await expect(diagnosis(page)).toContainText("1 row");
  const result = await page.workers()[0].evaluate(() => fetch("/").then(() => "sent", () => "blocked"));
  expect(result).toBe("blocked");
});

plain("every page has a strict policy with no unsafe scripts", async ({ request }) => {
  for (const path of ["/", ...toolList.map(({ id }) => toolPath(id)), "/blog", ...postList.map(({ slug }) => postPath(slug)), "/recipes", "/pricing", "/checkout/done", "/privacy", "/about", "/no-such-page"]) {
    const response = await request.get(path);
    const header = response.headers()["content-security-policy"];
    expect(header).toContain("default-src 'none'");
    expect(header).toContain("connect-src 'self'");
    const meta = /data-csp="hashed"[^>]*content="([^"]+)"/.exec(await response.text())?.[1];
    expect(meta, path).toMatch(/script-src 'self' .*'sha256-/);
    expect(meta).not.toContain("unsafe");
    // Only the About page, which has no file tools, may load anything from another company.
    if (path === "/about") expect(`${header} ${meta}`.match(/https:\/\/[^\s;]+/g)!.every((source) => /^https:\/\/(www\.google|recaptcha\.google|www\.gstatic)\.com\/recaptcha\/$/.test(source))).toBe(true);
    else expect(`${header} ${meta}`, path).not.toContain("http");
  }
});

test("nothing is stored on the device", async ({ page, context }) => {
  await openTool(page, PATH);
  await drop(page, `${CANARY}.csv`, `a,b\n${CANARY},1\n`);
  await expect(diagnosis(page)).toContainText("1 row");
  expect(await context.cookies()).toEqual([]);
  const stored = await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length]);
  expect(stored).toEqual([0, 0, 0]);
  expect(containsFileData(page.url())).toBe(false);
});

// The guard is only worth having if it catches a real leak, so leak on purpose.
plain.describe("the guard itself", () => {
  const leaky: [string, string, (context: BrowserContext) => Promise<unknown>][] = [
    ["a URL", "file data in a URL", (c) => c.pages()[0].evaluate((s) => fetch(`/x?d=${s}`), CANARY)],
    ["base64", "file data in a URL", (c) => c.pages()[0].evaluate((s) => fetch(`/x?d=${btoa(`rows:${s}...`)}`), CANARY)],
    ["a body", "file data in a request body", (c) => c.pages()[0].evaluate((s) => fetch("/x", { method: "POST", body: s }), CANARY)],
    ["a header", "file data in a header", (c) => c.pages()[0].evaluate((s) => fetch("/x", { headers: { "x-name": s } }), CANARY)],
    ["the console", "file data in the console", (c) => c.pages()[0].evaluate((s) => console.log(s), CANARY)],
  ];
  for (const [name, expected, leak] of leaky)
    plain(`catches a leak through ${name}`, async ({ page, context, baseURL }) => {
      const guard = watch(context, baseURL!);
      await page.goto("/");
      expect(await guard.leaks()).toEqual([]);
      await leak(context);
      expect(await guard.leaks()).toContain(expected);
    });
});
