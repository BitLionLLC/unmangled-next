import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTransport } from "nodemailer";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as activate } from "@/app/api/license/activate/route.api";
import { POST as claim } from "@/app/api/license/claim/route.api";
import { POST as recover } from "@/app/api/license/recover/route.api";
import { POST as refresh } from "@/app/api/license/refresh/route.api";
import { POST as checkout } from "@/app/api/checkout/route.api";
import { POST as portal } from "@/app/api/portal/route.api";
import { POST as deleteRecipes } from "@/app/api/recipes/delete/route.api";
import { POST as listRecipes } from "@/app/api/recipes/list/route.api";
import { POST as saveRecipe } from "@/app/api/recipes/save/route.api";
import { POST as webhook } from "@/app/api/stripe-webhook/route.api";
import { issueManageToken, newKey, normalizeKey, readManageToken, readToken } from "@/server/license";
import { priceId } from "@/server/prices";
import { FakeStripe } from "../fake-stripe";

vi.mock("nodemailer", () => ({ createTransport: vi.fn() }));
const sendMail = vi.fn();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const fake = new FakeStripe();
let dir: string;

beforeAll(() => fake.start());
afterAll(() => fake.stop());
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "licenses-"));
  vi.unstubAllEnvs();
  vi.useRealTimers();
  sendMail.mockReset();
  vi.mocked(createTransport).mockReset().mockReturnValue({ sendMail } as never);
  for (const [name, value] of Object.entries({
    STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test_only", STRIPE_STUB_PORT: String(fake.port),
    LICENSE_SECRET: "a-test-secret-that-is-long-enough-to-use", STORE_DIR: dir,
    SMTP_USER: "sender@site.test", SMTP_PASS: "smtp-password",
  })) vi.stubEnv(name, value);
});

type Route = (request: Request) => Promise<Response>;
async function post(route: Route, body: unknown, headers: Record<string, string> = {}) {
  const response = await route(
    new Request("https://site.test/api", { method: "POST", body: JSON.stringify(body), headers: { origin: "https://site.test", host: "site.test", ...headers } }),
  );
  // Netlify's proxy can replace these two with its own page, which would hide our message.
  expect([403, 404]).not.toContain(response.status);
  return { status: response.status, body: await response.json() };
}
const send = async (event: object, signature?: string) => {
  const signed = fake.signed(event);
  const response = await webhook(new Request("https://site.test/api", { method: "POST", body: signed.payload, headers: { "stripe-signature": signature ?? signed.signature } }));
  return { status: response.status, text: await response.text() };
};
async function buy(plan: "pass" | "pro") {
  const { body } = await post(checkout, { plan, from: "/pricing" });
  const id = (body.url as string).split("/").pop()!;
  const event = fake.pay(id);
  return { id, event, session: fake.get(id) };
}
/** Moves the clock without freezing timers the network code needs. */
const at = (time: number) => vi.useFakeTimers({ now: time, toFake: ["Date"] });

describe("checkout", () => {
  it("refuses to sell at a different price than the site shows", async () => {
    const id = priceId("pass", true);
    fake.prices[id] = 1900;
    const { status, body } = await post(checkout, { plan: "pass", from: "/pricing" });
    fake.prices[id] = 900;
    expect(status).toBe(503);
    expect(body.url).toBeUndefined();
  });

  it("keeps test and live prices apart", () => {
    const ids = [true, false].flatMap((test) => (["pass", "pro"] as const).map((plan) => priceId(plan, test)));
    expect(new Set(ids).size).toBe(4);
  });

  it("uses the Stripe prices, and a subscription only for Pro", async () => {
    const pass = (await buy("pass")).session;
    expect(pass.mode).toBe("payment");
    expect(pass.line_items_sent[0]).toEqual({ quantity: "1", price: "price_1UqP6cKTiWhpJMC5Fd2vqtsv" });
    expect(pass.amount_subtotal).toBe(900);
    const pro = (await buy("pro")).session;
    expect(pro.mode).toBe("subscription");
    expect(pro.line_items_sent[0].price).toBe("price_1UqP7DKTiWhpJMC5HmILIwp3");
    expect(pro.amount_subtotal).toBe(1500);
  });

  it("accepts nothing but the expected fields", async () => {
    expect((await post(checkout, { plan: "pass", from: "/pricing", file: "x" })).status).toBe(400);
    expect((await post(checkout, { plan: "gold", from: "/pricing" })).status).toBe(400);
    const { body } = await post(checkout, { plan: "pass", from: "https://evil.test" });
    expect(fake.get(body.url.split("/").pop()).cancel_url).toBe("https://site.test/pricing");
    expect((await post(checkout, { plan: "pass", from: "/" }, { origin: "https://evil.test" })).status).toBe(400);
    expect((await post(checkout, { plan: "pass", from: "/" }, { origin: "null" })).status).toBe(400);
  });

  it("refuses live keys by default and explains missing settings", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x");
    expect((await post(checkout, { plan: "pass", from: "/" })).status).toBe(503);
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect((await post(checkout, { plan: "pass", from: "/" })).body.error).toMatch(/aren’t set up/);
    expect(log.mock.calls.flat().join()).not.toContain("sk_live_x");
    log.mockRestore();
  });
});

describe("pass", () => {
  it("lasts 24 hours from payment, and the key works on another device", async () => {
    const { id, session } = await buy("pass");
    const mine = await post(claim, { session: id });
    const paid = fake.chargeOf(session.id).created * 1000;
    expect(mine.body).toMatchObject({ plan: "pass", expiresAt: paid + DAY });
    const other = await post(activate, { key: mine.body.key.toLowerCase().replaceAll("-", " ") });
    expect(other.body.expiresAt).toBe(paid + DAY);
    at(paid + DAY + 1000);
    expect((await post(activate, { key: mine.body.key })).body.error).toBe("This pass has ended.");
    expect((await post(claim, { session: id })).status).toBe(410);
  });

  it("stores only a hash of the key", async () => {
    const { id } = await buy("pass");
    const { key } = (await post(claim, { session: id })).body;
    const files = await readdir(dir);
    const saved = files.join() + (await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")))).join();
    expect(saved).not.toContain(key);
    expect(saved).not.toContain(normalizeKey(key));
  });

  it("can't be claimed without paying, or from another app's checkout", async () => {
    const { body } = await post(checkout, { plan: "pass", from: "/" });
    const id = body.url.split("/").pop();
    expect((await post(claim, { session: id })).status).toBe(409);
    expect((await post(claim, { session: "cs_test_0000000000000000" })).status).toBe(422);
    expect((await post(claim, { session: "../../etc" })).status).toBe(400);
    const { id: foreign, session } = await buy("pass");
    session.metadata = {};
    expect((await post(claim, { session: foreign })).status).toBe(422);
  });

  it("ends when refunded in full, but not in part", async () => {
    const { id } = await buy("pass");
    const { token, key } = (await post(claim, { session: id })).body;
    const charge = fake.chargeOf(id);
    charge.amount_refunded = 100;
    await send(fake.event("charge.refunded", charge));
    expect((await post(refresh, { token })).status).toBe(200);
    charge.refunded = true;
    expect((await send(fake.event("charge.refunded", charge))).status).toBe(200);
    expect((await post(refresh, { token })).body.error).toMatch(/refunded/);
    expect((await post(activate, { key })).status).toBe(410);
  });

  it("stops making keys for one purchase after five", async () => {
    const { id } = await buy("pass");
    const keys = [];
    for (let i = 0; i < 6; i++) keys.push((await post(claim, { session: id })).body.key);
    expect(new Set(keys.slice(0, 5)).size).toBe(5);
    expect(keys[5]).toBeNull();
    expect((await post(activate, { key: keys[0] })).status).toBe(200);
  });
});

describe("Pro", () => {
  async function subscribe() {
    const { id, session } = await buy("pro");
    const license = (await post(claim, { session: id })).body;
    return { license, sub: fake.get(session.subscription) };
  }
  const period = (sub: ReturnType<FakeStripe["get"]>) => sub.items.data[0];

  it("gives short-lived tokens that renew", async () => {
    const { license } = await subscribe();
    expect(license.expiresAt - Date.now()).toBeLessThanOrEqual(3 * DAY);
    at(Date.now() + 5 * DAY);
    const renewed = await post(refresh, { token: license.token });
    expect(renewed.body.expiresAt).toBeGreaterThan(Date.now());
  });

  it("keeps working after a renewal, and until the end of the month when canceled", async () => {
    const { license, sub } = await subscribe();
    period(sub).current_period_start += 30 * 86400;
    period(sub).current_period_end += 30 * 86400;
    await send(fake.event("invoice.paid", fake.invoice(sub)));
    at(Date.now() + 45 * DAY);
    expect((await post(refresh, { token: license.token })).status).toBe(200);
    vi.useRealTimers();
    sub.cancel_at_period_end = true;
    await send(fake.event("customer.subscription.updated", sub));
    expect((await post(refresh, { token: license.token })).status).toBe(200);
    sub.status = "canceled";
    await send(fake.event("customer.subscription.deleted", sub));
    expect((await post(refresh, { token: license.token })).body.error).toBe("This Pro subscription has ended.");
  });

  it("allows three days after a failed renewal, then recovers when paid", async () => {
    const { license, sub } = await subscribe();
    const now = Date.now();
    sub.status = "past_due";
    period(sub).current_period_start = Math.floor(now / 1000);
    period(sub).current_period_end = Math.floor(now / 1000) + 30 * 86400;
    await send(fake.event("invoice.payment_failed", fake.get(sub.latest_invoice)));
    expect((await post(refresh, { token: license.token })).status).toBe(200);
    at(now + 3 * DAY + HOUR);
    expect((await post(refresh, { token: license.token })).body.error).toMatch(/Update your card/);
    expect((await post(portal, { token: license.token })).body.url).toContain(sub.customer);
    sub.status = "active";
    vi.useRealTimers();
    await send(fake.event("invoice.paid", fake.invoice(sub)));
    expect((await post(refresh, { token: license.token })).status).toBe(200);
  });

  it("ends when the latest payment is refunded", async () => {
    const { license, sub } = await subscribe();
    const charge = fake.chargeOf(sub.id);
    charge.refunded = true;
    await send(fake.event("charge.refunded", charge));
    expect((await post(refresh, { token: license.token })).status).toBe(410);
  });

  it("opens the portal only for Pro", async () => {
    const { id } = await buy("pass");
    const { token } = (await post(claim, { session: id })).body;
    expect((await post(portal, { token })).status).toBe(422);
  });
});

describe("subscribing twice", () => {
  it("is refused while Pro is active or unpaid, and allowed once it has ended", async () => {
    const { id, session } = await buy("pro");
    const { token } = (await post(claim, { session: id })).body;
    const again = () => post(checkout, { plan: "pro", from: "/pricing", token });
    expect(await again()).toMatchObject({ status: 409, body: { error: expect.stringContaining("already have Pro") } });
    const sub = fake.get(session.subscription);
    sub.status = "past_due";
    await send(fake.event("customer.subscription.updated", sub));
    expect((await again()).body.error).toContain("update your card");
    sub.status = "canceled";
    await send(fake.event("customer.subscription.deleted", sub));
    expect((await again()).status).toBe(200);
    expect((await post(checkout, { plan: "pro", from: "/pricing", token: "made.up" })).status).toBe(200);
  });
});

describe("a lost license", () => {
  const mails = () => sendMail.mock.calls.map(([mail]) => mail);
  const buyAs = async (plan: "pass" | "pro", email: string) => {
    const bought = await buy(plan);
    Object.assign(bought.session, { status: "complete", customer_details: { email } });
    return bought;
  };
  const keyIn = (text: string) => /License key: (\S+)/.exec(text)![1];
  const linkIn = (text: string) => /https:\S+#manage=(\S+)/.exec(text)![1];

  it("comes back by email with a key that works and a link for canceling", async () => {
    const { session } = await buyAs("pro", "pat@example.test");
    expect(await post(recover, { email: " Pat@Example.test " })).toEqual({ status: 200, body: { sent: true } });
    expect(mails()).toHaveLength(1);
    expect(mails()[0].to).toBe("Pat@Example.test");
    expect(mails()[0].text).toContain("https://unmangled.com/pricing#manage=");
    expect((await post(activate, { key: keyIn(mails()[0].text) })).body.plan).toBe("pro");
    expect((await post(portal, { token: linkIn(mails()[0].text) })).body.url).toContain(session.customer);
  });

  it("answers the same for a stranger, and sends nothing", async () => {
    await buyAs("pass", "pat@example.test");
    expect(await post(recover, { email: "someone@example.test" })).toEqual({ status: 200, body: { sent: true } });
    expect(mails()).toHaveLength(0);
    expect((await post(recover, { email: "not an address" })).status).toBe(422);
    vi.stubEnv("SMTP_PASS", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(recover, { email: "someone@example.test" })).status).toBe(503);
    log.mockRestore();
  });

  it("can't be used to fill a mailbox, and works even after five keys", async () => {
    const { id } = await buyAs("pass", "five@example.test");
    for (let i = 0; i < 5; i++) await post(claim, { session: id });
    for (let i = 0; i < 3; i++) await post(recover, { email: "five@example.test" });
    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).not.toContain("#manage=");
    expect((await post(activate, { key: keyIn(mails()[0].text) })).status).toBe(200);
    at(Date.now() + 11 * 60_000);
    await post(recover, { email: "five@example.test" });
    expect(mails()).toHaveLength(2);
  });

  it("covers unpaid Pro, but not passes that ended, ended subscriptions, or other apps", async () => {
    const unpaid = fake.get((await buyAs("pro", "a@example.test")).session.subscription);
    unpaid.status = "past_due";
    unpaid.items.data[0].current_period_start -= 10 * 86400;
    await post(recover, { email: "a@example.test" });
    expect((await post(portal, { token: linkIn(mails()[0].text) })).status).toBe(200);
    sendMail.mockClear();
    fake.get((await buyAs("pro", "b@example.test")).session.subscription).status = "canceled";
    const pass = await buyAs("pass", "b@example.test");
    fake.chargeOf(pass.id).created -= 2 * 86400;
    const foreign = await buyAs("pass", "b@example.test");
    foreign.session.metadata = {};
    await post(recover, { email: "b@example.test" });
    expect(mails()).toHaveLength(0);
  });

  it("links expire, can't be forged, and aren't licenses", async () => {
    const { session } = await buyAs("pro", "pat@example.test");
    const secret = process.env.LICENSE_SECRET!;
    const link = issueManageToken(session.subscription, secret);
    expect(readManageToken(link, secret)).toBe(session.subscription);
    expect(readManageToken(link, secret, Date.now() + 25 * HOUR)).toBeNull();
    expect(readManageToken(link, "another-secret-that-is-long-enough-xx")).toBeNull();
    expect((await post(refresh, { token: link })).status).toBe(410);
    expect((await post(portal, { token: `${link}x` })).body.error).toContain("expired");
    const { token } = (await post(claim, { session: session.id })).body;
    expect(readManageToken(token, secret)).toBeNull();
  });
});

describe("saved recipes", () => {
  const recipe = { id: "0b5ad4a2-6f0e-4d7c-9a55-3f1f2f7c1a10", name: "Weekly", body: '{"version":1,"steps":[{"tool":"split"}]}' };
  const licensed = async (plan: "pass" | "pro") => {
    const { id } = await buy(plan);
    return { id, ...(await post(claim, { session: id })).body } as { id: string; token: string; key: string };
  };

  it("are there on another device with the same license, and on nobody else's", async () => {
    const { token, key } = await licensed("pro");
    expect((await post(saveRecipe, { token, ...recipe })).status).toBe(200);
    expect((await post(saveRecipe, { token, ...recipe })).status).toBe(200);
    const other = (await post(activate, { key })).body.token;
    expect((await post(listRecipes, { token: other })).body).toEqual({ recipes: [recipe] });
    const stranger = await licensed("pro");
    await post(deleteRecipes, { token: stranger.token, ids: recipe.id });
    expect((await post(listRecipes, { token: stranger.token })).body).toEqual({ recipes: [] });
    expect((await post(listRecipes, { token })).body.recipes).toHaveLength(1);
    await post(deleteRecipes, { token: other, ids: recipe.id });
    expect((await post(listRecipes, { token })).body).toEqual({ recipes: [] });
  });

  it("need Pro and a real token", async () => {
    const pass = await licensed("pass");
    expect((await post(saveRecipe, { token: pass.token, ...recipe })).status).toBe(422);
    expect((await post(listRecipes, { token: "made.up" })).status).toBe(410);
    expect((await post(deleteRecipes, { token: "made.up", ids: recipe.id })).status).toBe(410);
  });

  it("can still be deleted, but not read or added to, after the subscription ends", async () => {
    const { id, token } = await licensed("pro");
    await post(saveRecipe, { token, ...recipe });
    const subscription = fake.get(fake.get(id).subscription);
    subscription.status = "canceled";
    await send(fake.event("customer.subscription.deleted", subscription));
    expect((await post(listRecipes, { token })).status).toBe(410);
    expect((await post(saveRecipe, { token, ...recipe })).status).toBe(410);
    expect((await post(deleteRecipes, { token, ids: recipe.id })).status).toBe(200);
    subscription.status = "active";
    await send(fake.event("customer.subscription.updated", subscription));
    expect((await post(listRecipes, { token })).body).toEqual({ recipes: [] });
  });

  it("are refused when they aren't recipes, are too long, or are too many", async () => {
    const { token } = await licensed("pro");
    const save = async (change: object) => (await post(saveRecipe, { token, ...recipe, ...change })).status;
    for (const bad of [{ id: "x" }, { name: " " }, { name: "n".repeat(81) }, { body: "rows" }, { body: "null" }, { body: "{}" }, { file: "x" }]) expect(await save(bad)).toBe(400);
    const long = (length: number) => JSON.stringify({ version: 1, steps: ['"'.repeat(length)] });
    expect(await save({ body: long(19_000) })).toBe(200);
    expect(await save({ body: long(21_000) })).toBe(413);
    expect(await save({ body: long(90_000) })).toBe(413);
    const id = (n: number) => recipe.id.slice(0, -3) + String(n).padStart(3, "0");
    for (let n = 1; n < 100; n++) expect(await save({ id: id(n) })).toBe(200);
    expect(await save({ id: id(100) })).toBe(409);
    expect((await post(deleteRecipes, { token, ids: Array.from({ length: 100 }, (_, n) => id(n)).join() })).status).toBe(200);
  });
});

describe("webhooks", () => {
  it("rejects a bad or old signature", async () => {
    const { event } = await buy("pass");
    expect((await send(event, "t=1,v1=bad")).status).toBe(400);
    const old = fake.signed(event, Math.floor(Date.now() / 1000) - 3600);
    expect((await send(event, old.signature)).status).toBe(400);
  });

  it("ignores duplicates, and late events can't undo newer ones", async () => {
    const { id, event } = await buy("pass");
    expect((await send(event)).text).toContain("done");
    expect((await send(event)).text).toContain("duplicate");
    const { token } = (await post(claim, { session: id })).body;
    const charge = fake.chargeOf(id);
    charge.refunded = true;
    await send(fake.event("charge.refunded", charge));
    // The "paid" event, arriving again under a new ID after the refund.
    await send({ ...event, id: fake.id("evt") });
    expect((await post(refresh, { token })).status).toBe(410);
  });

  it("asks Stripe to retry when something fails, then handles the retry", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { event } = await buy("pass");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect((await send(event)).status).toBe(500);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    expect((await send(event)).text).toContain("done");
    log.mockRestore();
  });
});

describe("emails to the owner", () => {
  const mails = () => sendMail.mock.calls.map(([mail]) => mail);

  it("are sent once when a pass is bought", async () => {
    const { event, session } = await buy("pass");
    await send(event);
    await send(event);
    expect(mails()).toHaveLength(1);
    expect(mails()[0]).toMatchObject({ to: "grant@thebitlion.com", from: { address: "sender@site.test" }, subject: "[Test] Unmangled: pass purchased" });
    expect(mails()[0].text).toContain("$9.00");
    expect(mails()[0].text).toContain(`https://dashboard.stripe.com/test/payments/${session.payment_intent}`);
    expect(vi.mocked(createTransport).mock.calls[0][0]).toMatchObject({ secure: true, auth: { user: "sender@site.test", pass: "smtp-password" } });
  });

  it("are sent when Pro starts, fails to renew, and ends, but not in between", async () => {
    const { event, session } = await buy("pro");
    const sub = fake.get(session.subscription);
    const invoice = fake.get(sub.latest_invoice);
    await send(event);
    await send(fake.event("invoice.paid", invoice));
    await send(fake.event("invoice.payment_failed", { ...invoice, next_payment_attempt: Date.UTC(2027, 0, 5) / 1000 }));
    sub.cancel_at_period_end = true;
    await send(fake.event("customer.subscription.updated", sub));
    sub.status = "canceled";
    await send(fake.event("customer.subscription.deleted", { ...sub, cancellation_details: { reason: "payment_failed" } }));
    expect(mails().map((m) => m.subject.split(": ")[1])).toEqual(["Pro subscription started", "Pro payment failed", "Pro subscription ended"]);
    expect(mails()[1].text).toMatch(/\$15\.00[^]*January 5, 2027/);
    expect(mails()[2].text).toContain("failed payment");
  });

  it("are sent when a card is declined for a pass", async () => {
    const { session } = await buy("pass");
    const payment = fake.get(session.payment_intent);
    await send(fake.event("payment_intent.payment_failed", { ...payment, last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" } }));
    expect(mails()[0].subject).toContain("pass payment failed");
    expect(mails()[0].text).toContain("insufficient_funds");
  });

  it("wait for the money when a payment method is slow", async () => {
    const { session } = await buy("pass");
    await send(fake.event("checkout.session.completed", { ...session, payment_status: "unpaid" }));
    expect(mails()).toHaveLength(0);
    await send(fake.event("checkout.session.async_payment_succeeded", session));
    expect(mails()).toHaveLength(1);
  });

  it("aren't sent for another app's sales, and never include the buyer", async () => {
    const mine = await buy("pass");
    await send({ ...mine.event, data: { object: { ...mine.session, customer_details: { email: "buyer@example.test", name: "Pat Buyer" } } } });
    expect(JSON.stringify(mails())).not.toMatch(/buyer/i);
    const { event, session } = await buy("pass");
    session.metadata = {};
    await send(event);
    await send(fake.event("payment_intent.payment_failed", { ...fake.get(session.payment_intent), metadata: {} }));
    expect(mails()).toHaveLength(1);
  });

  it("can fail, or be left unset, without affecting the purchase", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValue(Object.assign(new Error("535 smtp-password rejected"), { code: "EAUTH" }));
    const { id, event } = await buy("pass");
    expect(await send(event)).toMatchObject({ status: 200 });
    expect((await post(claim, { session: id })).status).toBe(200);
    vi.stubEnv("SMTP_PASS", "");
    expect((await send((await buy("pass")).event)).status).toBe(200);
    expect(log.mock.calls).toEqual([["[notify]", "Error EAUTH"], ["[notify]", "SMTP_PASS is not set"]]);
    log.mockRestore();
  });
});

describe("tokens and keys", () => {
  it("rejects changed or foreign tokens", async () => {
    const { id } = await buy("pass");
    const { token } = (await post(claim, { session: id })).body;
    const [body, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), exp: 9e15 })).toString("base64url");
    for (const bad of [`${forged}.${signature}`, `${body}.x`, body, "", "a.b.c"]) expect((await post(refresh, { token: bad })).status).toBe(410);
    expect(readToken(token, "another-secret-that-is-long-enough-xx")).toBeNull();
  });

  it("makes readable keys and forgives common typing slips", () => {
    const key = newKey();
    expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(normalizeKey(key.toLowerCase().replaceAll("0", "o").replaceAll("1", "l"))).toBe(key.replaceAll("-", ""));
    expect(normalizeKey("short")).toBeNull();
  });
});
