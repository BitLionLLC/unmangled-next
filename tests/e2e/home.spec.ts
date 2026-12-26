import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fixtures } from "../fixtures";
import { CANARY, diagnosis, expect, openTool, test } from "./guard";

const dropAny = (page: Page, files: Record<string, string | Uint8Array>) =>
  page.getByLabel("Choose a data file").setInputFiles(
    Object.entries(files).map(([name, content]) => ({ name, mimeType: "text/plain", buffer: Buffer.from(content) })),
  );

test("a dropped file opens the right tool, with the file in it", async ({ page }) => {
  await openTool(page, "/");
  await dropAny(page, { [`${CANARY}.csv`]: fixtures.broken });
  await expect(page).toHaveURL(/\/csv-rows-wrong-number-of-columns$/);
  await expect(diagnosis(page)).toBeVisible();
  await expect(page.getByText("We opened this tool because some rows don’t line up with the header.")).toBeVisible();
  // A wrong guess costs one click, and the file comes along.
  await page.getByText("Use another tool for this file").click();
  await page.getByRole("button", { name: "Remove duplicate rows" }).click();
  await expect(page).toHaveURL(/\/remove-duplicate-rows-from-csv$/);
  await expect(diagnosis(page)).toBeVisible();
  await expect(page.getByText("We opened this tool because")).toHaveCount(0);
});

test("a real drop works anywhere on the page", async ({ page }) => {
  await openTool(page, "/");
  const data = await page.evaluateHandle((name) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['{"a": 1,}'], name));
    return transfer;
  }, `${CANARY}.json`);
  await page.dispatchEvent("h1", "drop", { dataTransfer: data });
  await expect(page).toHaveURL(/\/fix-invalid-json$/);
  await expect(diagnosis(page)).toBeVisible();
});

test("the sample and pasted text work too", async ({ page }) => {
  await openTool(page, "/");
  await page.getByRole("button", { name: "Try sample data" }).click();
  await expect(page).toHaveURL(/\/strange-characters-in-csv$/);
  await expect(diagnosis(page)).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Paste text instead" }).click();
  await page.getByLabel("Paste the contents of your file").fill(`<a><b>${CANARY}</b><b>2</b></a>`);
  await page.getByRole("button", { name: "Check this text" }).click();
  await expect(page).toHaveURL(/\/xml-to-excel$/);
  await expect(diagnosis(page)).toBeVisible();
});

test("works without a connection once the page has loaded", async ({ page, context }) => {
  await openTool(page, "/");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await dropAny(page, { [`${CANARY}.csv`]: fixtures.repeated });
  await expect(diagnosis(page)).toBeVisible();
  await expect(page).toHaveURL(/\/remove-duplicate-rows-from-csv$/);
});

test("a file without a problem stays here and offers the tools", async ({ page }) => {
  await openTool(page, "/");
  await dropAny(page, { [`${CANARY}.csv`]: `id,name\n1,${CANARY}\n2,Sam\n` });
  const heading = page.getByRole("heading", { name: "We didn’t find a problem in this file" });
  await expect(heading).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.getByRole("button", { name: "Split a large CSV" }).click();
  await expect(page).toHaveURL(/\/csv-too-large-to-open$/);
  await expect(diagnosis(page)).toBeVisible();
});

test("several CSVs: asks what to do, then takes all of them along", async ({ page }) => {
  const files = { "a.csv": `id,sku\n1,007\n2,${CANARY}\n`, "b.csv": `id,sku\n1,008\n2,${CANARY}\n` };
  await openTool(page, "/");
  await dropAny(page, files);
  await page.getByRole("button", { name: "Compare two CSVs" }).click();
  await expect(diagnosis(page)).toHaveText("0 added, 0 removed, and 1 changed.");
  await page.goto("/");
  await dropAny(page, files);
  await page.getByRole("button", { name: /fix them all the same way/ }).click();
  await expect(page).toHaveURL(/\/excel-removed-leading-zeros$/);
  await expect(page.getByText("1 more file will get the same settings")).toBeVisible();
});

test("a file no tool can read gets an explanation, and the next one still works", async ({ page }) => {
  await openTool(page, "/");
  await dropAny(page, { "photo.png": Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13) });
  await expect(page.getByRole("alert").first()).toContainText("This is a PNG image");
  await dropAny(page, { "a.json": '{"a": 1,}' });
  await expect(page).toHaveURL(/\/fix-invalid-json$/);
});
