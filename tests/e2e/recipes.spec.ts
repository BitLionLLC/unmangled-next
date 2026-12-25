import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import AxeBuilder from "@axe-core/playwright";
import { largeCsv } from "../fixtures";
import { CANARY, containsFileData, diagnosis, drop, dropOther, expect, openTool, STRIPE_ORIGIN, test, textOf, watch } from "./guard";

const DUPLICATES = "/remove-duplicate-rows-from-csv";
const DATES = "/csv-mixed-date-formats";
const SPLIT = "/csv-too-large-to-open";

const asFiles = (files: Record<string, string>) => Object.entries(files).map(([name, text]) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) }));
const zipOf = async (download: Download) =>
  Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await readFile(await download.path())))).map(([name, data]) => [name, strFromU8(data)]));
const results = (page: Page) => page.getByTestId("results");

async function buy(page: Page, button: string) {
  await page.goto("/pricing");
  await page.getByRole("button", { name: button }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: /is active$/ })).toBeVisible();
}
const buyPro = (page: Page) => buy(page, "Subscribe for $15 per month");
const buyPass = (page: Page) => buy(page, "Buy a pass for $9");

const week = (rows: string) => `sku,${CANARY}Date,qty\n${rows}`;
const first = week("A1,03/04/2026,1\nA1,03/04/2026,2\nB2,25/12/2026,3\n");

test("batch: drop several files, preview the first, pay, and all of them come back and get fixed", async ({ page, request }) => {
  await openTool(page, DUPLICATES);
  await page.getByLabel("Choose a CSV file").setInputFiles(asFiles({
    [`${CANARY}-1.csv`]: first,
    [`${CANARY}-2.csv`]: `qty,sku,${CANARY}Date\n1,C3,x\n2,C3,y\n`,
    [`${CANARY}-3.csv`]: `item,qty\nQ,${CANARY}\n`,
  }));
  await expect(page.getByText("2 more files will get the same settings")).toBeVisible();
  await page.getByRole("button", { name: "Compare only the first column" }).click();
  await expect(diagnosis(page)).toHaveText("1 of 3 rows is a duplicate.");
  await expect(page.getByRole("heading", { name: "Fix all 3 files for $9" })).toBeVisible();
  await page.getByRole("button", { name: "Pay $9 and fix 3 files" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await page.getByRole("link", { name: "Continue with your file" }).click();
  await expect(page.getByText("Your files and settings are back")).toBeVisible();
  await expect(page.getByText("2 more files will get the same settings")).toBeVisible();
  await page.getByRole("button", { name: "Fix all 3 files" }).click();

  await expect(results(page).getByRole("heading", { name: "2 of 3 files are ready" })).toBeFocused();
  await expect(results(page).getByText(/This file has no “sku” column/)).toBeVisible();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download all as a ZIP/ }).click();
  const zip = await zipOf(await waiting);
  expect(zip[`${CANARY}-1-no-duplicates.csv`]).toBe(week("A1,03/04/2026,1\nB2,25/12/2026,3\n"));
  expect(zip[`${CANARY}-2-no-duplicates.csv`]).toBe(`qty,sku,${CANARY}Date\n1,C3,x\n`);
  expect(zip[`${CANARY}-2-removed-rows.csv`]).toContain("2,C3,y");
  expect(zip["summary.txt"]).toContain("NOT DONE");
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  expect(containsFileData(await (await request.get(`${STRIPE_ORIGIN}/requests`)).text())).toBe(false);

  // The file that didn't fit can be opened to see why.
  await page.getByRole("button", { name: "Open this file by itself" }).click();
  await expect(diagnosis(page)).toHaveText("None of the 1 row are duplicates.");
});

test("batch: without a pass, the open file is still free", async ({ page }) => {
  await openTool(page, DUPLICATES);
  await drop(page, "a.csv", first);
  await page.getByLabel("Choose more files for the same settings").setInputFiles(asFiles({ "b.csv": first }));
  await expect(page.getByRole("heading", { name: "Fix all 2 files for $9" })).toBeVisible();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download only the open file, free" }).click();
  expect((await waiting).suggestedFilename()).toBe("a-no-duplicates.csv");
  await expect(page.getByTestId("summary")).toBeVisible();
});

test("batch: free in the tools that are always free", async ({ page }) => {
  await openTool(page, "/fix-invalid-json");
  await dropOther(page, "a.json", "{a:1,}");
  await page.getByLabel("Choose more files for the same settings").setInputFiles([{ name: "b.json", mimeType: "application/json", buffer: Buffer.from("{'b':2}") }]);
  await page.getByRole("button", { name: "Fix all 2 files" }).click();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download all as a ZIP/ }).click();
  expect(await zipOf(await waiting)).toMatchObject({ "a-fixed.json": '{"a":1}', "b-fixed.json": '{"b":2}' });
});

test("batch: changing a setting clears old results, and cancel stops the work", async ({ page }) => {
  await buyPass(page);
  await openTool(page, SPLIT);
  await page.getByLabel("Choose a CSV file").setInputFiles(asFiles({ "a.csv": largeCsv(30_000), "b.csv": largeCsv(30_000), "c.csv": largeCsv(30_000) }));
  await page.getByRole("button", { name: "Fix all 3 files" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Fix all 3 files" })).toBeVisible();
  await page.getByRole("button", { name: "Fix all 3 files" }).click();
  await expect(results(page)).toBeVisible();
  await page.getByLabel("Rows in each file").fill("20000");
  await expect(results(page)).toBeHidden();
  await page.getByRole("button", { name: "Fix all 3 files" }).click();
  await expect(results(page).getByRole("link")).toHaveCount(6);
});

/** A recipe's column names are stored with the license, so here only file names and cells are marked. */
const stock = `sku,added,qty\nA1,03/04/2026,1\nA1,03/04/2026,2\n${CANARY},25/12/2026,3\n`;

/** Makes the recipe from the brief: remove duplicates by SKU, fix the dates, split. */
async function makeRecipe(page: Page) {
  await openTool(page, DUPLICATES);
  await drop(page, `${CANARY}.csv`, stock);
  await page.getByRole("button", { name: "Compare only the first column" }).click();
  await expect(diagnosis(page)).toHaveText("1 of 3 rows is a duplicate.");
  await page.getByRole("button", { name: "Download all 2 remaining rows" }).click();
  await page.getByLabel("Or use the result in another tool").selectOption({ label: "Fix mixed dates" });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(DATES);
  await page.getByLabel(/^Day first/).check();
  await page.getByRole("button", { name: /^Download all 2/ }).click();
  await page.getByLabel("Or use the result in another tool").selectOption({ label: "Split a large CSV" });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(SPLIT);
  await page.getByLabel("Rows in each file").fill("1");
  await page.getByRole("button", { name: /^Download all 2/ }).click();
  const form = page.getByTestId("save-recipe");
  await expect(form.getByRole("listitem")).toHaveText([/^Remove duplicate rows: match by sku/, /^Fix mixed dates: .*day first$/, /^Split a large CSV: 1 rows? in each file$/]);
  await form.getByLabel("Recipe name").fill("Weekly stock");
  await form.getByRole("button", { name: "Save recipe" }).click();
  await form.getByRole("link", { name: "Go to your recipes" }).click();
  await expect(page.getByRole("heading", { name: "Weekly stock" })).toBeVisible();
}

test("recipe: build three steps, save them, and run them offline on new files", async ({ page, context }) => {
  await buyPro(page);
  await makeRecipe(page);
  await page.reload();
  await expect.poll(() => page.workers().length).toBeGreaterThan(0);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Run Weekly stock" }).click();
  await page.getByLabel("Choose files for Weekly stock").setInputFiles(asFiles({
    "next.csv": `added,sku\n05/02/2026,C3\n05/02/2026,C3\n28/02/2026,${CANARY}\n`,
    "american.csv": `added,sku\n05/02/2026,C3\n02/28/2026,D4\n`,
  }));
  await expect(results(page).getByRole("heading", { name: "1 of 2 files is ready" })).toBeFocused();
  await expect(results(page).getByText(/are month first/)).toBeVisible();
  await results(page).getByText("Look at the first rows").click();
  await expect(results(page).getByRole("region", { name: "After: first rows" })).toContainText("2026-02-05");
  const waiting = page.waitForEvent("download");
  await results(page).getByRole("link", { name: "next-part-2.csv" }).click();
  expect(await textOf(await waiting)).toBe(`added,sku\n2026-02-28,${CANARY}\n`);
  await expect(results(page).getByRole("link", { name: "next-removed-rows.csv" })).toBeVisible();
  await context.setOffline(false);
});

test("recipe: kept by Clear my data unless asked, and deleted only after confirming", async ({ page }) => {
  await buyPro(page);
  await makeRecipe(page);
  await page.getByRole("button", { name: "Clear my data" }).click();
  await expect(page.getByRole("heading", { name: "Weekly stock" })).toBeVisible();
  await page.getByRole("button", { name: "Delete Weekly stock" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("button", { name: "Also delete my 1 saved recipe" }).click();
  await expect(page.getByRole("heading", { name: "No recipes saved yet" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("recipes"))).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No recipes saved yet" })).toBeVisible();
});

test("recipe: follows the license to another device, and deleting it there deletes it here", async ({ page, browser, baseURL }) => {
  await buyPro(page);
  await makeRecipe(page);
  const key = await page.evaluate(() => (JSON.parse(localStorage.getItem("license")!) as { key: string }).key);
  const context = await browser.newContext({ baseURL });
  const guard = watch(context, baseURL!);
  const other = await context.newPage();
  await other.goto("/pricing");
  await other.getByLabel("License key").fill(key);
  await other.getByRole("button", { name: "Use this key" }).click();
  await expect(other.getByTestId("license")).toBeVisible();
  await other.goto("/recipes");
  await expect(other.getByRole("button", { name: "Run Weekly stock" })).toBeVisible();

  // Without a connection nothing is deleted, and the page says so.
  await context.setOffline(true);
  await other.getByRole("button", { name: "Delete Weekly stock" }).click();
  await other.getByRole("button", { name: "Yes, delete this recipe" }).click();
  await expect(other.getByText(/^Nothing was deleted/)).toBeVisible();
  await context.setOffline(false);
  await other.getByRole("button", { name: "Yes, delete this recipe" }).click();
  await expect(other.getByRole("heading", { name: "No recipes saved yet" })).toBeVisible();
  expect(await guard.leaks()).toEqual([]);
  await context.close();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No recipes saved yet" })).toBeVisible();
});

test("recipe: saved without a connection, or before recipes were stored online, it's sent later", async ({ page }) => {
  await buyPro(page);
  await page.route("**/api/recipes/save", (route) => route.abort());
  await makeRecipe(page);
  await expect(page.getByText("Saved in this browser only")).toBeVisible();
  await page.unroute("**/api/recipes/save");
  await page.reload();
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem("recipes")!) as { recipes: { account?: string }[] }).recipes[0].account)).toMatch(/^sub_/);
  await expect(page.getByText("Saved in this browser only")).toBeHidden();
  await page.evaluate(() => localStorage.removeItem("recipes"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Weekly stock" })).toBeVisible();
});

test("recipe: needs Pro to save and to run", async ({ page }) => {
  await buyPro(page);
  await makeRecipe(page);
  await page.evaluate(() => localStorage.removeItem("license"));
  await page.reload();
  await expect(page.getByText("Running recipes needs an active Pro license")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run Weekly stock" })).toBeHidden();
  await openTool(page, DUPLICATES);
  await drop(page, "a.csv", first);
  await page.getByRole("button", { name: /^Download all/ }).click();
  await expect(page.getByTestId("save-recipe").getByRole("link", { name: "See Pro" })).toBeVisible();
  await expect(page.getByLabel("Recipe name")).toBeHidden();
});

test("recipe and batch screens meet automated WCAG checks and fit a phone", async ({ page }) => {
  await buyPro(page);
  await makeRecipe(page);
  await page.getByRole("button", { name: "Run Weekly stock" }).click();
  await page.setViewportSize({ width: 320, height: 700 });
  const check = async (label: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`), label).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
  };
  await check("choosing files");
  await page.getByLabel("Choose files for Weekly stock").setInputFiles(asFiles({ "good.csv": stock, "a-file-with-a-very-long-name-that-goes-on-and-on-and-on.csv": "a,b\n1,2\n" }));
  await expect(results(page)).toBeVisible();
  await results(page).getByText("Look at the first rows").click();
  await expect(results(page).getByRole("region", { name: "After: first rows" })).toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await check(`results, ${colorScheme}`);
  }
});
