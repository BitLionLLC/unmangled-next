import { readFile } from "node:fs/promises";
import { type BrowserContext, type Download, expect, type Page, test as base } from "@playwright/test";

/** Added when a Pro subscriber saves or deletes a recipe. */
const RECIPE_FIELDS = ["token", "id", "name", "body", "ids"];

/** Put this in file names, headers, and cells. It must never appear in a request or a log. */
export const CANARY = "Zq7Canary";

export const STRIPE_ORIGIN = "http://localhost:3212";

/** The only things the site may send to its own server. */
const ALLOWED_FIELDS = ["plan", "from", "session", "key", "token", "email"];

/** The marker as it would look in a URL, JSON, base64 at any offset, hex, or UTF-16. */
const disguises = [
  CANARY,
  ...[0, 1, 2].map((shift) =>
    Buffer.from("\0".repeat(shift) + CANARY).toString("base64").slice(shift ? 4 : 0, -4),
  ),
  Buffer.from(CANARY).toString("hex"),
  [...CANARY].join("\0"),
].map((s) => s.toLowerCase());

export const containsFileData = (text: string) => {
  const forms = [text];
  try {
    forms.push(decodeURIComponent(text));
  } catch {
    /* not URL-encoded */
  }
  return forms.some((form) => disguises.some((d) => form.toLowerCase().includes(d)));
};

export function watch(context: BrowserContext, origin: string) {
  const leaks: string[] = [];
  const pending: Promise<void>[] = [];
  let count = 0;
  context.on("request", (request) => {
    const url = request.url();
    if (/^(blob|data):/.test(url)) return; // Never leaves the device.
    count++;
    // Checkout is a visit to Stripe's own page. The site's pages may never load anything from it.
    const atStripe = url.startsWith(`${STRIPE_ORIGIN}/`) && request.isNavigationRequest();
    if (!url.startsWith(`${origin}/`) && !atStripe) leaks.push(`request to another site: ${new URL(url).origin}`);
    // HEAD is how Next.js checks that a linked static page exists. It has no body, and its
    // address and headers are checked below like any other.
    if (!["GET", "HEAD"].includes(request.method()) && !atStripe) {
      const { pathname } = new URL(url);
      const allowed = pathname.startsWith("/api/recipes/") ? RECIPE_FIELDS : ALLOWED_FIELDS;
      const fields = pathname.startsWith("/api/") ? Object.keys(request.postDataJSON() ?? {}) : null;
      if (!fields?.every((field) => allowed.includes(field))) leaks.push(`unexpected ${request.method()} request`);
    }
    if (containsFileData(url)) leaks.push("file data in a URL");
    if (containsFileData(request.postDataBuffer()?.toString("latin1") ?? "")) leaks.push("file data in a request body");
    pending.push(
      request.allHeaders().then(
        (headers) => {
          if (containsFileData(JSON.stringify(headers))) leaks.push("file data in a header");
        },
        () => {},
      ),
    );
  });
  context.on("console", (message) => {
    if (containsFileData(message.text())) leaks.push("file data in the console");
  });
  context.on("page", (page) => page.on("websocket", () => leaks.push("a WebSocket was opened")));
  return {
    get requests() {
      return count;
    },
    async leaks() {
      await Promise.all(pending);
      return leaks;
    },
  };
}

/** Every browser test runs under this guard, whatever it is testing. */
export const test = base.extend<{ guard: ReturnType<typeof watch> }>({
  guard: [
    async ({ context, baseURL }, use) => {
      const guard = watch(context, baseURL!);
      await use(guard);
      expect(await guard.leaks(), "a request or log contained file data").toEqual([]);
      expect(guard.requests, "the guard saw no traffic, so it isn't working").toBeGreaterThan(0);
    },
    { auto: true },
  ],
});

export { expect };

export async function drop(page: Page, name: string, content: string | Uint8Array) {
  await page.getByLabel("Choose a CSV file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(content) });
}

/** Chooses a file in a tool that reads something other than a CSV. */
export async function dropOther(page: Page, name: string, content: string | Uint8Array) {
  await page.getByLabel(/^Choose an? .+ file$/).setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(content) });
}

/** Chooses several files at once, in a tool that takes more than one. */
export async function dropAll(page: Page, files: Record<string, string>) {
  await page.getByLabel("Choose CSV files").setInputFiles(
    Object.entries(files).map(([name, content]) => ({ name, mimeType: "text/csv", buffer: Buffer.from(content) })),
  );
}

/** The page is usable once its worker is running. */
export async function openTool(page: Page, path: string) {
  await page.goto(path);
  await expect.poll(() => page.workers().length).toBeGreaterThan(0);
}

export const diagnosis = (page: Page) => page.getByTestId("diagnosis");
export const textOf = async (download: Download) => readFile(await download.path(), "utf8");
