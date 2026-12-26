import { sheetRows, xlsx } from "../fixtures";
import { CANARY, diagnosis, drop, expect, openTool, test, textOf } from "./guard";

const book = xlsx([
  { name: "Cover", rows: sheetRows([["Report"]]) },
  { name: "June", rows: sheetRows([["id", CANARY], [1, CANARY], [1, CANARY], [2, "b"]]) },
  { name: "May", rows: sheetRows([["sku"], ["a"], ["a"], ["a"], ["c"]]) },
]);

test("opens a workbook, switches sheets, and downloads a CSV", async ({ page }) => {
  await openTool(page, "/remove-duplicate-rows-from-csv");
  await drop(page, `${CANARY}.xlsx`, book);
  const sheet = page.getByRole("combobox", { name: "Sheet" });
  await expect(sheet).toHaveValue("June");
  await expect(diagnosis(page)).toContainText("1");
  await sheet.selectOption("May");
  await expect(diagnosis(page)).toContainText("2");
  await expect(sheet).toHaveValue("May");
  await page.getByRole("button", { name: /^Download / }).click();
  // The removed rows are a second file, so the page lists both.
  const waiting = page.waitForEvent("download");
  await page.getByRole("link", { name: /no-duplicates\.csv$/ }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  expect(await textOf(file)).toBe("sku\na\nc\n");
});

test("the home page opens a workbook in the right tool", async ({ page }) => {
  await openTool(page, "/");
  await page.getByTestId("any-file").locator("input[type=file]").setInputFiles({ name: "a.xlsx", mimeType: "", buffer: Buffer.from(book) });
  await expect(page).toHaveURL(/duplicate/);
  await expect(page.getByRole("combobox", { name: "Sheet" })).toHaveValue("June");
});

test("the zeros tool explains why it needs the original CSV", async ({ page }) => {
  await openTool(page, "/excel-removed-leading-zeros");
  await drop(page, "a.xlsx", book);
  await expect(page.getByRole("alert").first()).toContainText("start from the original CSV");
});
