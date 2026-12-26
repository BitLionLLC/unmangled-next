import { rm, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { largeCsv, largeJson, largeXml, x12 } from "../fixtures";
import { CANARY, diagnosis, expect, openTool, test, textOf } from "./guard";

/** Longest time the page went without being able to respond, since the last call. */
const longestPause = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { worst?: number };
    const worst = w.worst;
    if (worst === undefined) {
      let last = performance.now();
      const tick = () => {
        const now = performance.now();
        w.worst = Math.max(w.worst!, now - last);
        last = now;
        setTimeout(tick, 5);
      };
      tick();
    }
    w.worst = 0;
    return Math.round(worst ?? 0);
  });

test("200,000 rows: the page stays responsive and the download is complete", async ({ page }, info) => {
  const source = largeCsv(200_000, CANARY);
  const path = info.outputPath("big.csv");
  await writeFile(path, source);
  await openTool(page, "/csv-rows-wrong-number-of-columns");
  await longestPause(page);

  // From disk, as a visitor would. Passing a buffer makes the test itself block the page.
  await page.getByLabel("Choose a CSV file").setInputFiles(path);
  await expect(diagnosis(page)).toHaveText("All 200,000 rows have 7 columns.", { timeout: 30_000 });
  const checking = await longestPause(page);

  // Through checkout and back, so saving and restoring a file this size is covered too.
  await page.getByRole("button", { name: "Pay $9 and download" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await page.getByRole("link", { name: "Continue with your file" }).click();
  await expect(diagnosis(page)).toHaveText("All 200,000 rows have 7 columns.", { timeout: 30_000 });
  await longestPause(page);
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all 200,000 corrected rows" }).click();
  expect((await textOf(await waiting)) === source).toBe(true);
  const building = await longestPause(page);

  process.stdout.write(`      longest pause: ${checking} ms checking, ${building} ms building\n`);
  expect(checking).toBeLessThan(100);
  expect(building).toBeLessThan(100);
  await rm(path);
});

test("the newer tools stay responsive with 200,000 rows", async ({ page }, info) => {
  test.setTimeout(120_000);
  const path = info.outputPath("big.csv");
  await writeFile(path, largeCsv(200_000, CANARY));
  const slugs = ["strange-characters-in-csv", "remove-duplicate-rows-from-csv", "merge-csv-files-with-different-columns", "compare-two-csv-files", "csv-mixed-date-formats", "shopify-product-csv-errors", "vlookup-two-csv-files", "csv-numbers-stored-as-text", "match-csv-to-import-template", "remove-personal-data-from-csv"];
  for (const slug of slugs) {
    await openTool(page, `/${slug}`);
    await longestPause(page);
    const input = page.getByLabel(/^Choose (a CSV file|CSV files)$/);
    await input.setInputFiles(/merge|compare|vlookup/.test(slug) ? [path, path] : path);
    await expect(diagnosis(page)).toBeVisible({ timeout: 30_000 });
    const pause = await longestPause(page);
    process.stdout.write(`      ${slug}: longest pause ${pause} ms\n`);
    expect(pause, slug).toBeLessThan(100);
  }
  await rm(path);
});

test("the document tools stay responsive with 200,000 records", async ({ page }, info) => {
  test.setTimeout(120_000);
  const lines = Array.from({ length: 200_000 }, (_, i) => `PO1*${i + 1}*1*EA*1.00**SK*${CANARY}${i}`);
  const cases: [slug: string, content: string][] = [
    // A comma missing after every record, so the list of changes is long too.
    ["fix-invalid-json", largeJson(200_000, CANARY).replaceAll("},\n", "}\n")],
    ["nested-json-to-excel", largeJson(200_000, CANARY)],
    ["xml-to-excel", largeXml(200_000, CANARY)],
    ["base64-to-file", Buffer.from(largeCsv(200_000, CANARY)).toString("base64")],
    ["ofx-qfx-qbo-to-excel", `OFXHEADER:100\n\n<OFX><STMTRS><BANKTRANLIST>\n${Array.from({ length: 200_000 }, (_, i) => `<STMTTRN><TRNTYPE>POS<DTPOSTED>20260304<TRNAMT>-1.00<FITID>${CANARY}${i}<NAME>Shop</STMTTRN>`).join("\n")}\n</BANKTRANLIST></STMTRS></OFX>`],
    ["read-edi-850-purchase-order", x12("850", [["BEG*00*SA*BIG**20260302", ...lines]])],
  ];
  for (const [slug, content] of cases) {
    const path = info.outputPath("big.txt");
    await writeFile(path, content);
    await openTool(page, `/${slug}`);
    await longestPause(page);
    await page.getByLabel(/^Choose an? .+ file$/).setInputFiles(path);
    await expect(diagnosis(page)).toBeVisible({ timeout: 30_000 });
    const checking = await longestPause(page);
    const button = page.getByRole("button", { name: /^Download / }).first();
    await button.click();
    await expect(page.getByTestId("summary")).toBeVisible({ timeout: 30_000 });
    const building = await longestPause(page);
    process.stdout.write(`      ${slug}: longest pause ${checking} ms checking, ${building} ms building\n`);
    expect(Math.max(checking, building), slug).toBeLessThan(100);
    await rm(path);
  }
});

test("a batch of large files doesn't freeze the page", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Buy a pass for $9" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your pass is active" })).toBeVisible();
  const paths = [1, 2, 3].map((n) => info.outputPath(`big-${n}.csv`));
  await Promise.all(paths.map((path) => writeFile(path, largeCsv(200_000, CANARY))));
  await openTool(page, "/remove-duplicate-rows-from-csv");
  await page.getByLabel("Choose a CSV file").setInputFiles(paths);
  await expect(diagnosis(page)).toBeVisible({ timeout: 30_000 });
  await longestPause(page);
  await page.getByRole("button", { name: "Fix all 3 files" }).click();
  await expect(page.getByRole("heading", { name: "All 3 files are ready" })).toBeVisible({ timeout: 60_000 });
  const pause = await longestPause(page);
  process.stdout.write(`      batch of 3 files: longest pause ${pause} ms\n`);
  expect(pause).toBeLessThan(100);
  await Promise.all(paths.map((path) => rm(path)));
});
