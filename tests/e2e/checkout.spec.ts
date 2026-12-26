import type { Page } from "@playwright/test";
import { STRIPE_ORIGIN } from "./guard";
import { CANARY, containsFileData, diagnosis, drop, expect, openTool, test, textOf } from "./guard";

const COLUMNS = "/csv-rows-wrong-number-of-columns";
// 1,500 good rows and one with an extra comma.
const csv = `id,${CANARY}Col\n${Array.from({ length: 1500 }, (_, i) => `${i + 1},${CANARY}${i}`).join("\n")}\n1501,${CANARY}, extra\n`;

const buyFrom = async (page: Page) => {
  await page.getByRole("button", { name: "Pay $9 and download" }).click();
  await expect(page.getByRole("heading", { name: "Test checkout" })).toBeVisible();
};
const stored = (page: Page) => page.evaluate(async () => ({ databases: (await indexedDB.databases()).length, note: localStorage.getItem("saved-work") }));

test("drop, preview, pay, work comes back, full download", async ({ page, request }) => {
  await openTool(page, COLUMNS);
  await drop(page, `${CANARY}.csv`, csv);
  await page.getByLabel("Join the extra pieces into one column").check();
  await page.getByLabel("Column with the stray comma").selectOption("1");
  await expect(page.getByRole("heading", { name: "Download all 1,501 corrected rows for $9" })).toBeVisible();
  await buyFrom(page);
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Your pass is active" })).toBeVisible();
  expect(page.url()).not.toContain("session_id");
  await page.getByRole("link", { name: "Continue with your file" }).click();

  await expect(page.getByText("Your file and settings are back")).toBeVisible();
  await expect(page.getByLabel("Join the extra pieces into one column")).toBeChecked();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 1,501 corrected rows" }).click();
  const text = await textOf(await waiting);
  expect(text.trim().split("\n")).toHaveLength(1502);
  expect(text).toContain(`1501,"${CANARY}, extra"`);
  await expect.poll(() => stored(page)).toEqual({ databases: 0, note: null });

  // Stripe itself must not have received anything about the file either.
  expect(containsFileData(await (await request.get(`${STRIPE_ORIGIN}/requests`)).text())).toBe(false);
});

test("backing out of checkout keeps the work, and Clear my data removes it", async ({ page }) => {
  await openTool(page, COLUMNS);
  await drop(page, "a.csv", csv);
  await buyFrom(page);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByText("Your file and settings are back")).toBeVisible();
  await expect(diagnosis(page)).toHaveText("1 of 1,501 rows has a problem.");
  expect((await stored(page)).databases).toBe(1);
  await page.getByRole("button", { name: "Clear my data" }).click();
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
  expect(await stored(page)).toEqual({ databases: 0, note: null });
});

test("saved work is deleted after 24 hours", async ({ page }) => {
  await openTool(page, COLUMNS);
  await drop(page, "a.csv", csv);
  await buyFrom(page);
  await page.goto("/privacy");
  await page.evaluate(() => {
    const note = JSON.parse(localStorage.getItem("saved-work")!);
    localStorage.setItem("saved-work", JSON.stringify({ ...note, at: note.at - 25 * 3_600_000 }));
  });
  await page.goto(COLUMNS);
  await expect.poll(() => stored(page)).toEqual({ databases: 0, note: null });
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
});

test("a file too large to save: pay in a new tab, and the first tab unlocks", async ({ page, context }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ quota: 1000, usage: 900 });
  });
  await openTool(page, COLUMNS);
  await drop(page, "a.csv", csv);
  await page.getByRole("button", { name: "Pay $9 and download" }).click();
  await expect(page.getByText("Keep this tab open.")).toBeVisible();
  const opening = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open checkout in a new tab" }).click();
  const second = await opening;
  await second.getByRole("button", { name: "Pay" }).click();
  await expect(second.getByText(/file is open in another tab/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download all 1,500 corrected rows" })).toBeVisible();
});

test("a key works on another device, and a refund ends it", async ({ page, browser, request }) => {
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Buy a pass for $9" }).click();
  await expect(page.getByRole("heading", { name: "Test checkout" })).toBeVisible();
  const session = page.url().split("/").pop();
  await page.getByRole("button", { name: "Pay" }).click();
  const key = await page.locator("main code").innerText();

  const other = await (await browser.newContext()).newPage();
  await other.goto("/pricing");
  await other.getByLabel("License key").fill("WRONG-KEY");
  await other.getByRole("button", { name: "Use this key" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "don’t recognize" })).toBeVisible();
  await other.getByLabel("License key").fill(key.toLowerCase());
  await other.getByRole("button", { name: "Use this key" }).click();
  await expect(other.getByText(/Your pass is active until/)).toBeVisible();

  await request.get(`${STRIPE_ORIGIN}/refund?id=${session}`);
  await other.evaluate(() => {
    const license = JSON.parse(localStorage.getItem("license")!);
    localStorage.setItem("license", JSON.stringify({ ...license, checkedAt: 0 }));
  });
  await other.reload();
  await expect(other.getByText("This purchase was refunded")).toBeVisible();
  await other.context().close();
});

test("Pro: subscribe, then manage the subscription", async ({ page }) => {
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Subscribe for $15 per month" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Pro is active" })).toBeVisible();
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Manage subscription" }).click();
  await expect(page.getByRole("heading", { name: "Test portal" })).toBeVisible();
});

test("Pro: the pricing page doesn’t sell a second one", async ({ page }) => {
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Subscribe for $15 per month" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Pro is active" })).toBeVisible();
  await page.goto("/pricing");
  await expect(page.getByText("You have Pro.")).toBeVisible();
  await expect(page.getByText("Included in your Pro")).toBeVisible();
  await expect(page.getByRole("button", { name: /Subscribe|Buy a pass/ })).toHaveCount(0);
});

test("without a license, the pricing page offers a new key and a way to cancel", async ({ page }) => {
  await page.route("**/api/license/recover", (route) => route.fulfill({ json: { sent: true } }));
  await page.goto("/pricing");
  await page.getByLabel("Email address").fill("pat@example.test");
  await page.getByRole("button", { name: "Email me" }).click();
  await expect(page.getByText("an email is on its way")).toBeVisible();
  // An old or invented link says so, and leaves nothing in the address bar.
  await page.goto("/pricing#manage=manage.e30.x");
  await expect(page.getByRole("alert").filter({ hasText: "This link has expired" })).toBeVisible();
  expect(page.url()).not.toContain("manage");
});

test("too many requests get a clear message", async ({ page }) => {
  await page.route("**/api/license/activate", (route) => route.fulfill({ status: 429, body: "" }));
  await page.goto("/pricing");
  await page.getByLabel("License key").fill("ANY");
  await page.getByRole("button", { name: "Use this key" }).click();
  await expect(page.getByText("too many tries in a short time")).toBeVisible();
});

test("an unpaid or invented checkout link unlocks nothing", async ({ page }) => {
  await page.goto("/checkout/done?session_id=cs_test_00000000000000000");
  await expect(page.getByRole("heading", { name: "We couldn’t confirm the payment" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("license"))).toBeNull();
});
