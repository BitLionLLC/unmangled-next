import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { fixtures, largeCsv } from "../fixtures";
import { CANARY, diagnosis, drop, dropAll, expect, openTool, test, textOf } from "./guard";

const SPLIT = "/csv-too-large-to-open";
const ZEROS = "/excel-removed-leading-zeros";
const COLUMNS = "/csv-rows-wrong-number-of-columns";

const canaryCsv = (rows: number) => `id,${CANARY}Col,zip\n${Array.from({ length: rows }, (_, i) => `${i + 1},${CANARY}${i},0${1000 + i}`).join("\n")}\n`;

test("split: drop, preview, adjust, download every part as a ZIP", async ({ page }) => {
  await openTool(page, SPLIT);
  await drop(page, `${CANARY}.csv`, canaryCsv(900));
  await expect(diagnosis(page)).toContainText("900 rows");
  await page.getByLabel("Rows in each file").fill("300");
  await expect(page.getByTestId("after")).toHaveText("3 files");
  await page.getByRole("button", { name: "Download all 900 split rows" }).click();
  await expect(page.getByTestId("summary")).toContainText("Rows read900");
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all as a ZIP" }).click();
  const zip = unzipSync(new Uint8Array(await readFile(await (await waiting).path())));
  expect(Object.keys(zip)).toEqual([1, 2, 3].map((n) => `${CANARY}-part-${n}.csv`).concat("summary.txt"));
  const parts = Object.entries(zip).filter(([n]) => n.endsWith(".csv")).map(([, data]) => strFromU8(data));
  const header = `id,${CANARY}Col,zip\n`;
  expect(parts.every((p) => p.startsWith(header))).toBe(true);
  expect(header + parts.map((p) => p.slice(header.length)).join("")).toBe(canaryCsv(900));
});

test("zeros: shows what Excel would do, then keeps the original values", async ({ page }) => {
  await openTool(page, ZEROS);
  await drop(page, `${CANARY}.csv`, canaryCsv(3));
  await expect(diagnosis(page)).toHaveText("Excel would change values in 3 of 3 rows.");
  await expect(page.getByRole("checkbox", { name: /zip/ })).toBeChecked();
  await expect(page.locator("del", { hasText: /^1000$/ })).toBeVisible();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download all 3 rows/ }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe(`${CANARY}.xlsx`);
  const book = unzipSync(new Uint8Array(await readFile(await download.path())));
  expect(strFromU8(book["xl/sharedStrings.xml"])).toContain(">01000<");
});

test("columns: exact lines, choices, and a review file", async ({ page }) => {
  await openTool(page, COLUMNS);
  await drop(page, "people.csv", fixtures.broken);
  await expect(diagnosis(page)).toHaveText("7 of 9 rows have a problem.");
  await expect(page.getByText("Line 3", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Download all 8 corrected rows" }).click();
  await expect(page.getByRole("link", { name: "people-needs-review.csv" })).toBeVisible();
  await page.getByLabel("Join the extra pieces into one column").check();
  await expect(page.getByLabel("Column with the stray comma")).toHaveValue("1");
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 9 corrected rows" }).click();
  expect(await textOf(await waiting)).toContain('2,"Lee, Sam",Denver');
});

test("pasted text and sample data work in every tool", async ({ page }) => {
  for (const path of [SPLIT, ZEROS, COLUMNS]) {
    await openTool(page, path);
    await page.getByRole("button", { name: "Try sample data" }).click();
    await expect(diagnosis(page)).toBeFocused();
    await page.getByRole("button", { name: "Use a different file" }).click();
    await page.getByRole("button", { name: "Paste text instead" }).click();
    await page.getByLabel(/Paste your rows/).fill(`id,zip\n1,${CANARY}\n2,00501`);
    await page.getByRole("button", { name: "Check this text" }).click();
    await expect(diagnosis(page)).toContainText("2 rows");
  }
});

test("the free limit offers the first 1,000 rows, clearly labeled", async ({ page }) => {
  await openTool(page, SPLIT);
  await expect(page.getByText("downloads up to 1,000 rows")).toBeVisible(); // Stated before a file is picked.
  await drop(page, "orders.csv", canaryCsv(2500));
  await expect(page.getByRole("heading", { name: "Download all 2,500 split rows for $9" })).toBeVisible();
  await page.getByRole("button", { name: "Download the first 1,000 rows free" }).click();
  await expect(page.getByTestId("summary")).toContainText("Rows skipped1,500");
  await expect(page.getByText(/1,500 rows not included because the free download/)).toBeVisible();
});

test("passes the whole result to the next tool in memory", async ({ page }) => {
  await openTool(page, COLUMNS);
  await drop(page, `${CANARY}.csv`, canaryCsv(1500));
  await page.getByRole("button", { name: "Download the first 1,000 rows free" }).click();
  await page.getByRole("button", { name: "Keep leading zeros in Excel" }).click();
  await expect(page).toHaveURL(ZEROS);
  await expect(diagnosis(page)).toHaveText("Excel would change values in 1,500 of 1,500 rows.");
  await expect(page.getByText(`${CANARY}-fixed.csv`)).toBeVisible();
});

test("useful errors, and a way to carry on", async ({ page }) => {
  await openTool(page, SPLIT);
  await drop(page, "empty.csv", "");
  await expect(page.getByRole("alert").filter({ hasText: "This file is empty" })).toBeVisible();
  await drop(page, "book.csv", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]));
  await expect(page.getByRole("alert").filter({ hasText: "Excel workbook" })).toBeVisible();
  await drop(page, "ok.csv", fixtures.semicolon);
  await expect(page.getByText("separated by semicolon")).toBeVisible();
});

test("everything still works after the connection drops", async ({ page, context }) => {
  for (const path of [SPLIT, ZEROS, COLUMNS]) {
    await openTool(page, path);
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    await drop(page, "a.csv", canaryCsv(50));
    await expect(diagnosis(page)).toContainText("50 rows");
    await page.getByRole("button", { name: /^Download all 50/ }).click();
    await expect(page.getByTestId("summary")).toContainText("Rows read50");
    await context.setOffline(false);
  }
});

test("a long job can be cancelled and started again", async ({ page }) => {
  await openTool(page, SPLIT);
  await drop(page, "big.csv", largeCsv(600_000));
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
  await drop(page, "small.csv", canaryCsv(5));
  await expect(diagnosis(page)).toContainText("5 rows");
});

const ENCODING = "/strange-characters-in-csv";
const DUPLICATES = "/remove-duplicate-rows-from-csv";
const MERGE = "/merge-csv-files-with-different-columns";
const COMPARE = "/compare-two-csv-files";
const DATES = "/csv-mixed-date-formats";
const SHOPIFY = "/shopify-product-csv-errors";

test("encoding: repairs garbled text and saves UTF-8", async ({ page }) => {
  await openTool(page, ENCODING);
  await drop(page, `${CANARY}.csv`, fixtures.garbled);
  await expect(diagnosis(page)).toHaveText("2 of 5 rows have garbled text that can be repaired.");
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 5 rows as UTF-8" }).click();
  expect(await textOf(await waiting)).toBe("\uFEFFid,name,note\n1,Zoë,It’s fine\n2,José,twice\n3,S\ufffdren,lost\n4,Ada,plain\n5,Łukasz,already right\n");
});

test("encoding: the visitor can pick another reading", async ({ page }) => {
  await openTool(page, ENCODING);
  await drop(page, "names.csv", fixtures.windows1252);
  await expect(diagnosis(page)).toContainText("Windows-1252");
  await page.getByRole("radio", { name: /Central Europe/ }).check();
  await expect(diagnosis(page)).toContainText("Windows-1250");
});

test("duplicates: by column, ignoring case, with a row picked by hand", async ({ page }) => {
  await openTool(page, DUPLICATES);
  await drop(page, `${CANARY}.csv`, fixtures.repeated);
  await expect(diagnosis(page)).toHaveText("1 of 6 rows is a duplicate.");
  await page.getByRole("button", { name: "Compare only the first column" }).click();
  await page.getByRole("checkbox", { name: "email" }).check();
  await page.getByRole("checkbox", { name: "id" }).uncheck();
  await page.getByRole("checkbox", { name: /Ignore spaces/ }).check();
  await page.getByRole("checkbox", { name: /Ignore capital/ }).check();
  await expect(diagnosis(page)).toHaveText("2 of 6 rows are duplicates.");
  await page.getByRole("radio", { name: "Keep line 5" }).check();
  await page.getByRole("button", { name: "Download all 4 remaining rows" }).click();
  await expect(page.getByTestId("summary")).toContainText("Rows removed2");
  await expect(page.getByRole("link", { name: `${CANARY}-removed-rows.csv` })).toBeVisible();
  const waiting = page.waitForEvent("download");
  await page.getByRole("link", { name: `${CANARY}-no-duplicates.csv` }).click();
  expect(await textOf(await waiting)).toBe("id,email,phone\n2,sam@example.com,555\n3,ADA@example.com ,777\n4,,1\n5,,2\n");
});

test("merge: add files one by one, fix a match, download", async ({ page }) => {
  await openTool(page, MERGE);
  await dropAll(page, { [`${CANARY}1.csv`]: `id,mail\n1,${CANARY}\n` });
  await expect(page.getByText("Add another CSV")).toBeVisible();
  await dropAll(page, { "b.csv": "Contact,ID\nx@example.com,2\n" });
  await expect(diagnosis(page)).toHaveText("2 files with 2 rows, and 2 columns that aren’t in every file.");
  await page.getByLabel("mail, from b.csv").selectOption({ label: "Contact" });
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 2 merged rows" }).click();
  expect(await textOf(await waiting)).toBe(`id,mail\n1,${CANARY}\n2,x@example.com\n`);
  await page.getByLabel("mail, from b.csv").selectOption({ label: "Leave empty" });
  await expect(page.getByText("These columns won’t be in the merged file")).toBeVisible();
  await page.getByRole("button", { name: "Add Contact as its own column" }).click();
  await expect(page.getByLabel("Contact, from b.csv")).toHaveValue("0");
});

test("a bad file among several is named, and can be removed", async ({ page }) => {
  await openTool(page, MERGE);
  await dropAll(page, { "a.csv": "id\n1\n", "empty.csv": "" });
  await expect(page.getByRole("alert").filter({ hasText: "File 2: This file is empty" })).toBeVisible();
  await page.getByRole("button", { name: "Remove empty.csv" }).click();
  await dropAll(page, { "b.csv": "id\n2\n" });
  await expect(diagnosis(page)).toHaveText("2 files with 2 rows, all with the same columns.");
});

test("compare: finds changes, swaps files, and changes the key", async ({ page }) => {
  await openTool(page, COMPARE);
  await dropAll(page, { "old.csv": `sku,name,price\n1,${CANARY},5\n2,b,6\n3,c,7\n` });
  await dropAll(page, { "new.csv": `price,sku,name\n7,3,c\n9,1,${CANARY}\n1,4,d\n` });
  await expect(diagnosis(page)).toHaveText("1 added, 1 removed, and 1 changed.");
  await expect(page.locator("del", { hasText: /^5$/ })).toBeVisible();
  await page.getByRole("group", { name: "Look for changes in" }).getByLabel("price").uncheck();
  await expect(diagnosis(page)).toHaveText("1 added, 1 removed, and 0 changed.");
  await page.getByRole("button", { name: "Swap old and new" }).click();
  await expect(page.locator("ins", { hasText: /^5$/ })).toBeVisible();
  await page.getByRole("button", { name: "Download all 3 lines of differences" }).click();
  await expect(page.getByTestId("summary")).toContainText("Rows changed1");
});

test("a file passed on to compare counts as the new one", async ({ page }) => {
  await openTool(page, DUPLICATES);
  await drop(page, "list.csv", `id,v\n1,${CANARY}\n1,${CANARY}\n2,b\n`);
  await page.getByRole("button", { name: /^Download all/ }).click();
  await page.getByRole("button", { name: "Compare two CSVs" }).click();
  await expect(page.getByText("Now add the old file")).toBeVisible();
  await dropAll(page, { "earlier.csv": `id,v\n1,${CANARY}\n` });
  await expect(diagnosis(page)).toHaveText("1 added, 0 removed, and 0 changed.");
});

test("dates: waits for a decision before it offers a download", async ({ page }) => {
  await openTool(page, DATES);
  await drop(page, `${CANARY}.csv`, fixtures.mixedDates);
  await expect(page.getByText(/Choose how to read the unclear dates in ordered/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Download/ })).toHaveCount(0);
  await expect(page.getByText("Waiting for you").first()).toBeVisible();
  await page.getByLabel(/^Day first/).check();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download all 11/ }).click();
  expect(await textOf(await waiting)).toContain("\n3,2026-04-03\n");
});

test("shopify: lists problems, corrects what it can, and names the rest", async ({ page }) => {
  await openTool(page, SHOPIFY);
  await drop(page, `${CANARY}.csv`, fixtures.products);
  await expect(diagnosis(page)).toHaveText("5 of 6 rows have a problem.");
  await page.getByLabel(/separates thousands/).check();
  await page.getByLabel(/Set to draft/).check();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 6 product rows" }).click();
  const text = await textOf(await waiting);
  expect(text).toContain("Canvas Tote,canvas-tote,T-1,Color,Natural,24.00,active,shopify,deny,manual");
  expect(text).toContain("Wool Blanket,wool-blanket,B-1,Title,Default Title,1299,draft");
  await expect(page.getByText(/still need your attention/)).toBeVisible();
});

test("the new tools work after the connection drops", async ({ page, context }) => {
  const single: Record<string, Uint8Array> = { [ENCODING]: fixtures.garbled, [DUPLICATES]: fixtures.repeated, [DATES]: fixtures.mixedDates, [SHOPIFY]: fixtures.products };
  for (const path of [...Object.keys(single), MERGE, COMPARE]) {
    await openTool(page, path);
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    if (path in single) await drop(page, "a.csv", single[path]);
    else await dropAll(page, { "a.csv": "id,x\n1,2\n", "b.csv": "id,x\n1,3\n" });
    await expect(diagnosis(page)).toBeVisible();
    if (path === DATES) await page.getByLabel(/^Day first/).check();
    await page.getByRole("button", { name: /^Download all/ }).click();
    await expect(page.getByTestId("summary")).toBeVisible();
    await context.setOffline(false);
  }
});

test("both files and all choices survive checkout", async ({ page }) => {
  await openTool(page, COMPARE);
  const rows = (price: number) => `id,name,price\n${Array.from({ length: 1500 }, (_, i) => `${i},${CANARY},${price}`).join("\n")}\n`;
  await dropAll(page, { "old.csv": rows(1) });
  await dropAll(page, { "new.csv": rows(2) });
  await expect(diagnosis(page)).toHaveText("0 added, 0 removed, and 1,500 changed.");
  await page.getByRole("checkbox", { name: /Ignore capital/ }).check();
  await page.getByRole("button", { name: "Pay $9 and download" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await page.getByRole("link", { name: "Continue with your file" }).click();
  await expect(page.getByText("Your files and settings are back")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Ignore capital/ })).toBeChecked();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 1,500 lines of differences" }).click();
  expect((await textOf(await waiting)).split("\n")).toHaveLength(1502);
});
