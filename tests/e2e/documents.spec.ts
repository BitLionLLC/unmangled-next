import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { invoice, order, receipt, reply, shipment, tinyPdf, x12 } from "../fixtures";
import { CANARY, diagnosis, dropOther, expect, openTool, test, textOf } from "./guard";

async function download(page: Page, name: string | RegExp) {
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name }).click();
  return waiting;
}

test("JSON: names the line, shows each change, and goes on to a table", async ({ page }) => {
  await openTool(page, "/fix-invalid-json");
  await dropOther(page, `${CANARY}.json`, `[\n  {"id": "${CANARY}1", 'zip': 02134},\n  {"id": "${CANARY}2" "zip": 1,}\n]`);
  await expect(diagnosis(page)).toHaveText("Line 2 breaks this JSON: the wrong kind of quotation marks.");
  await expect(page.getByTestId("changes").locator("tbody tr")).toHaveCount(4);
  await page.getByLabel("Drop the zeros and keep a number").check();
  await expect(page.getByTestId("changes")).toContainText("2134");
  const file = await download(page, "Download the repaired JSON");
  expect(file.suggestedFilename()).toBe(`${CANARY}-fixed.json`);
  expect(JSON.parse(await textOf(file))).toEqual([{ id: `${CANARY}1`, zip: 2134 }, { id: `${CANARY}2`, zip: 1 }]);
  await page.getByRole("button", { name: "Nested JSON to Excel" }).click();
  await expect(diagnosis(page)).toHaveText("Found 2 records in this file.");
});

test("JSON: a problem that can't be repaired blocks the download and names the place", async ({ page }) => {
  await openTool(page, "/fix-invalid-json");
  await dropOther(page, "a.json", '{\n  "a": 1\n  : 2\n}');
  await expect(diagnosis(page)).toHaveText("This JSON breaks on line 3.");
  await expect(page.getByRole("button", { name: /^Download/ })).toHaveCount(0);
});

test("nested JSON: choose how lists are handled, then pass the rows on as a CSV", async ({ page }) => {
  await openTool(page, "/nested-json-to-excel");
  await dropOther(page, `${CANARY}.json`, JSON.stringify({ orders: [{ id: CANARY, tags: ["a"], items: [{ sku: "01" }, { sku: "02" }] }, { id: "2", items: [] }] }));
  await expect(diagnosis(page)).toHaveText("Found 2 records in “orders”.");
  await expect(page.getByTestId("after").locator("tbody tr")).toHaveCount(3);
  await page.getByLabel("A separate table for each list").check();
  await expect(page.getByTestId("after").locator("table")).toHaveCount(3);
  await page.getByLabel("Keep each list in one cell").check();
  await expect(page.getByTestId("after").locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("One row for each item").check();
  const file = await download(page, "Download all 3 rows");
  expect(file.suggestedFilename()).toBe(`${CANARY}.xlsx`);
  await page.getByRole("button", { name: "Remove duplicate rows" }).click();
  await expect(diagnosis(page)).toBeVisible();
  await expect(page.getByText(`${CANARY}.csv`)).toBeVisible();
});

test("XML: pick the record and the fields", async ({ page }) => {
  await openTool(page, "/xml-to-excel");
  await dropOther(page, `${CANARY}.xml`, `<shop name="${CANARY}"><order id="1"><line n="1"/><line n="2"/></order><order id="2"><line n="3"/></order></shop>`);
  await expect(diagnosis(page)).toHaveText("Found 2 “order” records.");
  await page.getByLabel("What is one row?").selectOption({ label: "shop/order/line (3)" });
  await expect(page.getByTestId("after").locator("tbody tr")).toHaveCount(3);
  await page.getByLabel(/^shop\.name/).check();
  await page.getByLabel(/^order\.id/).check();
  await page.getByRole("radio", { name: "CSV" }).check();
  const file = await download(page, "Download all 3 rows");
  expect((await textOf(file)).replace("\uFEFF", "")).toBe(`n,order.id,shop.name\r\n1,1,${CANARY}\r\n2,1,${CANARY}\r\n3,2,${CANARY}\r\n`);
});

test("Base64: previews a PDF as a picture and saves the exact file", async ({ page }) => {
  await openTool(page, "/base64-to-file");
  const pdf = tinyPdf(CANARY);
  await page.getByRole("button", { name: "Paste text instead" }).click();
  await page.getByLabel(/^Paste the Base64 text/).fill(Buffer.from(pdf).toString("base64"));
  await page.getByRole("button", { name: "Check this text" }).click();
  await expect(diagnosis(page)).toContainText("This is a PDF");
  await expect(page.getByTestId("pdf-page")).toBeVisible();
  const ink = await page.getByTestId("pdf-page").evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 100 && data[i + 3] > 200) dark++;
    return dark;
  });
  expect(ink).toBeGreaterThan(500);
  await page.getByLabel("File name").fill(`${CANARY}.pdf`);
  const file = await download(page, "Download the PDF");
  expect(file.suggestedFilename()).toBe(`${CANARY}.pdf`);
  expect(new Uint8Array(await readFile(await file.path()))).toEqual(pdf);
});

test("Base64: the PDF preview still works after the connection drops", async ({ page, context }) => {
  await openTool(page, "/base64-to-file");
  await expect.poll(() => page.workers().length).toBe(2);
  await context.setOffline(true);
  await dropOther(page, "a.txt", Buffer.from(tinyPdf()).toString("base64"));
  await expect(page.getByTestId("pdf-page")).toBeVisible();
});

test("Base64: scripts inside a decoded page or image never run", async ({ page }) => {
  await openTool(page, "/base64-to-file");
  const html = `<html><script>window.ran = true</script><img src=x onerror="window.ran = true">${CANARY}</html>`;
  await dropOther(page, "a.txt", `data:text/html;base64,${Buffer.from(html).toString("base64")}`);
  await expect(page.getByTestId("decoded")).toHaveText(html);
  await expect(page.getByText("This kind of file can run code when you open it.")).toBeVisible();
  expect(await page.evaluate(() => "ran" in window)).toBe(false);
});

test("Base64: a damaged image or PDF says so instead of showing nothing", async ({ page }) => {
  await openTool(page, "/base64-to-file");
  await dropOther(page, "a.txt", Buffer.from("%PDF-1.4 nothing useful").toString("base64"));
  await expect(page.getByText("This PDF can’t be shown here.")).toBeVisible();
  await page.getByRole("button", { name: "Use a different file" }).click();
  await dropOther(page, "b.txt", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64"));
  await expect(page.getByText("This image can’t be shown here.")).toBeVisible();
});

test("EDI 850: plain English, unknown codes as they are, and a workbook", async ({ page }) => {
  await openTool(page, "/read-edi-850-purchase-order");
  await dropOther(page, `${CANARY}.edi`, x12("850", [order.map((s) => s.replace("PO-48213", CANARY)), order], { element: "|", segment: "\n" }));
  await expect(diagnosis(page)).toHaveText("Found 2 purchase orders with 4 line items.");
  await expect(page.getByTestId("facts")).toContainText("Ship no earlier than2026-03-09");
  await expect(page.getByTestId("lines")).toContainText("XYZ|partner|own");
  await page.getByLabel("Show order").selectOption({ index: 1 });
  await expect(page.getByRole("heading", { name: "Order PO-48213" })).toBeVisible();
  const file = await download(page, "Download all 4 lines");
  const zip = unzipSync(new Uint8Array(await readFile(await file.path())));
  expect(strFromU8(zip["xl/workbook.xml"])).toContain('name="All segments"');
  expect(Object.values(zip).some((part) => strFromU8(part).includes(CANARY))).toBe(true);
});

test("EDI 810: says when the total is wrong, and compares its lines with another file", async ({ page }) => {
  await openTool(page, "/read-edi-810-invoice");
  await dropOther(page, "bad.edi", x12("810", [invoice("61380")]));
  await expect(diagnosis(page)).toHaveText("This invoice doesn’t add up.");
  await expect(page.getByTestId("checks")).toContainText("Invoice total613.80603.44Doesn’t agree");
  await page.getByRole("button", { name: "Use a different file" }).click();
  await dropOther(page, `${CANARY}.edi`, x12("810", [invoice("60344")]));
  await expect(diagnosis(page)).toHaveText("Found 1 invoice with 2 line items.");
  await download(page, "Download all 2 lines");
  await page.getByRole("button", { name: "Compare two CSVs" }).click();
  await expect(page.getByLabel("Files so far")).toContainText(`${CANARY}-lines.csv`);
});

test("EDI 856: items with their cartons and orders", async ({ page }) => {
  await openTool(page, "/read-edi-856-ship-notice");
  await dropOther(page, `${CANARY}.edi`, x12("856", [shipment]));
  await expect(diagnosis(page)).toHaveText("This shipment has 3 item lines in 2 cartons.");
  await expect(page.getByTestId("lines")).toContainText("PO-1PALLET1CARTON1110each");
  await download(page, "Download all 3 lines");
});

test("EDI 855 and 997: what was accepted, in one sentence", async ({ page }) => {
  await openTool(page, "/read-edi-855-order-acknowledgment");
  await dropOther(page, "a.edi", x12("855", [reply]));
  await expect(diagnosis(page)).toHaveText("The seller didn’t accept this order exactly as it was.");
  await openTool(page, "/read-edi-997-functional-acknowledgment");
  await dropOther(page, "b.edi", x12("997", [receipt]));
  await expect(diagnosis(page)).toHaveText("1 of 2 documents was rejected.");
  await expect(page.getByTestId("lines")).toContainText("value 3 isn’t one of the allowed codes");
});

test("a file of the wrong kind gets a useful message", async ({ page }) => {
  await openTool(page, "/read-edi-850-purchase-order");
  await dropOther(page, "a.edi", x12("810", [invoice("1")]));
  await expect(page.getByRole("alert").first()).toContainText("Use “Read an EDI 810” for it.");
});
