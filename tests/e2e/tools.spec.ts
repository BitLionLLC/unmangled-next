import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { fixtures, largeCsv } from "../fixtures";
import { CANARY, diagnosis, drop, expect, openTool, test, textOf } from "./guard";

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
