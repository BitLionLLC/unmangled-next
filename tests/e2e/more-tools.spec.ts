import type { Page } from "@playwright/test";
import { CANARY, diagnosis, drop, dropAll, dropOther, expect, openTool, test, textOf } from "./guard";

const LOOKUP = "/vlookup-two-csv-files";
const NUMBERS = "/csv-numbers-stored-as-text";
const TEMPLATE = "/match-csv-to-import-template";
const MASK = "/remove-personal-data-from-csv";
const BANK = "/ofx-qfx-qbo-to-excel";

const statement = `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><ACCTID>${CANARY}6789<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>POS<DTPOSTED>20260304<TRNAMT>-64.18<FITID>${CANARY}1<NAME>${CANARY} Market</STMTTRN>
<STMTTRN><TRNTYPE>DEP<DTPOSTED>20260302<TRNAMT>2150.00<FITID>${CANARY}2<NAME>Payroll</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

async function download(page: Page, name: string | RegExp) {
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name }).click();
  return waiting;
}

test("lookup: adds columns, asks about repeated IDs, and swaps the files", async ({ page }) => {
  await openTool(page, LOOKUP);
  await dropAll(page, { "orders.csv": `order,sku\n1,${CANARY}A\n2,${CANARY}B\n3,none\n`, "prices.csv": `sku,price\n${CANARY}B,5\n${CANARY}A,7\n${CANARY}A,8\n` });
  await expect(diagnosis(page)).toHaveText("2 of 3 rows have a match.");
  await expect(page.getByRole("button", { name: /^Download all/ })).toHaveCount(0);
  await page.getByLabel("Use the last row").check();
  expect(await textOf(await download(page, "Download all 3 rows"))).toBe(`order,sku,price\n1,${CANARY}A,8\n2,${CANARY}B,5\n3,none,\n`);
  await page.getByRole("button", { name: "Swap the two files" }).click();
  await expect(diagnosis(page)).toHaveText("All 3 rows have a match.");
});

test("numbers: waits for a decision, then writes plain numbers", async ({ page }) => {
  await openTool(page, NUMBERS);
  await drop(page, `${CANARY}.csv`, `id,amount\n${CANARY},"$1,250"\n2,(45)\n3,980\n`);
  await expect(page.getByText(/could mean thousands or decimals/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Download all/ })).toHaveCount(0);
  await page.getByLabel(/^A dot/).check();
  expect(await textOf(await download(page, /^Download all 3 rows/))).toBe(`id,amount\n${CANARY},1250\n2,-45\n3,980\n`);
});

test("template: pasted headings are matched, and columns can be moved, filled, and removed", async ({ page }) => {
  await openTool(page, TEMPLATE);
  await drop(page, "people.csv", `E-mail,Given name,Note\n${CANARY}@example.com,${CANARY},x\n`);
  await page.getByLabel("Or paste the headings").fill("First Name\nEmail\nCountry\nExtra");
  await page.getByRole("button", { name: "Use these headings" }).click();
  await expect(page.getByLabel("Source of Email")).toHaveValue("0");
  await expect(page.getByLabel("Source of First Name")).toHaveValue("1");
  await page.getByLabel("Fill empty cells of Country with").fill("US");
  await page.getByRole("button", { name: "Remove Extra" }).click();
  await page.getByRole("button", { name: "Move Email up" }).click();
  await expect(page.getByText("These columns of your file won’t be in the new one")).toBeVisible();
  expect(await textOf(await download(page, /^Download all 1 row/))).toBe(`Email,First Name,Country\n${CANARY}@example.com,${CANARY},US\n`);
});

test("template: takes the headings from a file, and says so when there are none", async ({ page }) => {
  await openTool(page, TEMPLATE);
  await drop(page, "people.csv", `E-mail,Note\n${CANARY},x\n`);
  const input = page.getByLabel("Choose the template file");
  await input.setInputFiles({ name: "empty.csv", mimeType: "text/csv", buffer: Buffer.from("") });
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toBeVisible();
  await input.setInputFiles({ name: `${CANARY}.csv`, mimeType: "text/csv", buffer: Buffer.from("Email;Name\nsample;x\n") });
  await expect(page.getByLabel("Heading 2")).toHaveValue("Name");
  await expect(page.getByLabel("Source of Email")).toHaveValue("0");
});

test("mask: hides what it finds, and warns about what is kept", async ({ page }) => {
  await openTool(page, MASK);
  await drop(page, "orders.csv", `id,email,city,note\n1,${CANARY}@example.com,Boston,mail ${CANARY}@example.com\n2,b@example.com,Denver,\n3,${CANARY}@example.com,Boston,\n`);
  await expect(diagnosis(page)).toHaveText("3 of 4 columns may hold personal data.");
  await expect(page.getByText(/Still readable in the new file: city/)).toBeVisible();
  await page.getByLabel("What to do with city").selectOption({ label: "Remove the column" });
  const text = await textOf(await download(page, /^Download all 3 rows/));
  expect(text).toBe("id,email,note\n1,person1@example.com,mail [email]\n2,person2@example.com,\n3,person1@example.com,\n");
});

test("bank: a table of transactions, passed on to the template tool", async ({ page }) => {
  await openTool(page, BANK);
  await dropOther(page, `${CANARY}.qfx`, statement);
  await expect(diagnosis(page)).toHaveText("Found 2 transactions in 1 account.");
  await expect(page.getByTestId("accounts")).toContainText("Checking ending 6789");
  await page.getByLabel("Oldest first").check();
  await expect(page.getByTestId("after").locator("tbody tr").first()).toContainText("Payroll");
  expect((await download(page, "Download all 2 transactions")).suggestedFilename()).toBe(`${CANARY}.xlsx`);
  await page.getByRole("button", { name: "Match an import template" }).click();
  await expect(diagnosis(page)).toContainText("2 rows with");
  await expect(page.getByLabel("Heading 1", { exact: true })).toHaveValue("Date");
});

test("the home page knows a bank file, and offers to match two tables", async ({ page }) => {
  await openTool(page, "/");
  const input = page.getByTestId("any-file").locator("input[type=file]").first();
  await input.setInputFiles({ name: "download.qbo", mimeType: "application/octet-stream", buffer: Buffer.from(statement) });
  await expect(page).toHaveURL(new RegExp(`${BANK}$`));
  await expect(diagnosis(page)).toHaveText("Found 2 transactions in 1 account.");
  await openTool(page, "/");
  await input.setInputFiles(["a.csv", "b.csv"].map((name) => ({ name, mimeType: "text/csv", buffer: Buffer.from("id,x\n1,2\n") })));
  await page.getByRole("button", { name: "Match two files by ID" }).click();
  await expect(diagnosis(page)).toHaveText("Your one row has a match.");
});

test("these tools work after the connection drops", async ({ page, context }) => {
  for (const path of [LOOKUP, NUMBERS, TEMPLATE, MASK, BANK]) {
    await openTool(page, path);
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    if (path === LOOKUP) await dropAll(page, { "a.csv": "id,x\n1,2\n", "b.csv": "id,y\n1,3\n" });
    else if (path === BANK) await dropOther(page, "a.ofx", statement);
    else await drop(page, "a.csv", `email,total\n${CANARY}@example.com,$5.00\n`);
    await expect(diagnosis(page)).toBeVisible();
    await page.getByRole("button", { name: /^Download all/ }).click();
    await expect(page.getByTestId("summary")).toBeVisible();
    await context.setOffline(false);
  }
});
