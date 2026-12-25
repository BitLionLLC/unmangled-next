import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Page, test as plain } from "@playwright/test";
import { expect, test } from "./guard";

const GOOGLE = "https://www.google.com/recaptcha/";

/** Stands in for Google's script, so these tests don't need Google. Records every request to it. */
async function fakeGoogle(page: Page) {
  const requests: string[] = [];
  await page.route(`${GOOGLE}**`, (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      contentType: "text/javascript",
      body: `window.grecaptcha = { ready: (f) => f(), render: (el, o) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = "I'm not a robot";
        b.onclick = () => o.callback("answer"); el.append(b); return 0; } };`,
    });
  });
  return requests;
}

// Under the guard: opening the page contacts nobody else.
test("the About page loads nothing from Google until it's needed", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Grant Reighard, CEO of BitLion, LLC");
  await page.waitForLoadState("networkidle");
});

plain("the owner's address isn't in any published file", async () => {
  const files = (await readdir("out", { recursive: true, withFileTypes: true })).filter((f) => f.isFile() && /\.(html|js|txt|xml|json|webmanifest)$/.test(f.name));
  expect(files.length).toBeGreaterThan(20);
  for (const file of files) expect(await readFile(join(file.parentPath, file.name), "utf8"), file.name).not.toMatch(/grant@|@thebitlion/i);
});

plain("a message is sent after the robot check, and a failure keeps the text", async ({ page }) => {
  const google = await fakeGoogle(page);
  const bodies: unknown[] = [];
  await page.route("**/api/contact", (route) => {
    bodies.push(route.request().postDataJSON());
    return bodies.length === 1 ? route.fulfill({ status: 502, json: { error: "Try again in a minute." } }) : route.fulfill({ json: { sent: true } });
  });
  // Arrives through a link, so this also proves the page gets its own policy.
  await page.goto("/privacy");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About" }).click();
  await page.getByLabel("Your name").fill("Ada");
  await page.getByLabel("Your email address").fill("ada@example.com");
  await page.getByLabel("Topic").selectOption("Bug report");
  await page.getByLabel("Message", { exact: true }).fill("It broke.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Tick the");
  expect(bodies).toEqual([]);
  await page.getByRole("button", { name: "I'm not a robot" }).click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Try again in a minute.");
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("It broke.");
  await page.getByRole("button", { name: "I'm not a robot" }).click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your message is sent." })).toContainText("ada@example.com");
  expect(bodies[1]).toEqual({ name: "Ada", email: "ada@example.com", topic: "Bug report", message: "It broke.", captcha: "answer" });
  expect(google).toHaveLength(1);
});

plain("the email address appears after the robot check", async ({ page }) => {
  await fakeGoogle(page);
  await page.route("**/api/contact/email", (route) => route.fulfill({ json: { email: "owner@site.test" } }));
  await page.goto("/about");
  await page.getByRole("button", { name: "Show the email address" }).click();
  await page.getByRole("button", { name: "I'm not a robot" }).click();
  await expect(page.getByRole("link", { name: "owner@site.test" })).toHaveAttribute("href", "mailto:owner@site.test");
});

plain("a blocked robot check says so", async ({ page }) => {
  await page.route(`${GOOGLE}**`, (route) => route.abort());
  await page.goto("/about");
  await page.getByRole("button", { name: "Show the email address" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("couldn’t load from Google");
});

plain("Google's script is gone after leaving, by link or by Back", async ({ page }) => {
  await fakeGoogle(page);
  const loaded = () => page.evaluate(() => "grecaptcha" in window);
  const blocked = () => page.evaluate((url) => fetch(url).then(() => "sent", () => "blocked"), `${GOOGLE}api.js`);
  const use = async () => {
    await page.getByRole("button", { name: "Show the email address" }).click();
    await expect(page.getByRole("button", { name: "I'm not a robot" })).toBeVisible();
    expect(await loaded()).toBe(true);
  };
  await page.goto("/pricing");
  await page.getByRole("link", { name: "About", exact: true }).click();
  await use();
  await page.goBack();
  await expect(page).toHaveURL(/\/pricing$/);
  expect(await loaded()).toBe(false);
  await page.getByRole("link", { name: "About", exact: true }).click();
  await use();
  await page.getByRole("link", { name: "Recipes", exact: true }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  expect(await loaded()).toBe(false);
  expect(await blocked()).toBe("blocked");
});
