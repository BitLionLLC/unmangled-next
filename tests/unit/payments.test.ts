import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as activate } from "@/app/api/license/activate/route.api";
import { POST as claim } from "@/app/api/license/claim/route.api";
import { POST as refresh } from "@/app/api/license/refresh/route.api";
import { POST as checkout } from "@/app/api/checkout/route.api";
import { POST as portal } from "@/app/api/portal/route.api";
import { POST as webhook } from "@/app/api/stripe-webhook/route.api";
import { newKey, normalizeKey, readToken } from "@/server/license";
import { priceId } from "@/server/prices";
import { FakeStripe } from "../fake-stripe";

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
  for (const [name, value] of Object.entries({
    STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test_only", STRIPE_STUB_PORT: String(fake.port),
    LICENSE_SECRET: "a-test-secret-that-is-long-enough-to-use", STORE_DIR: dir,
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
