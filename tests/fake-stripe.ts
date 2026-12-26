/**
 * A stand-in for the parts of Stripe this site uses, so the whole purchase can be tested
 * without an account. The site talks to it through the real Stripe library.
 */
import { createServer, type Server } from "node:http";
import Stripe from "stripe";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const secret = "whsec_test_only";
const signer = new Stripe("sk_test_signer");
const seconds = () => Math.floor(Date.now() / 1000);

export class FakeStripe {
  objects = new Map<string, Obj>();
  events: Obj[] = [];
  requests: string[] = [];
  /** The amounts of the test prices, in cents. */
  prices: Record<string, number> = { price_1UqP6cKTiWhpJMC5Fd2vqtsv: 900, price_1UqP7DKTiWhpJMC5HmILIwp3: 1500 };
  webhookUrl: string | null = null;
  port = 0;
  private count = 0;
  private server: Server | null = null;

  id(prefix: string) {
    return `${prefix}_test_${String(++this.count).padStart(6, "0")}${Math.random().toString(36).slice(2, 12).padEnd(10, "x")}`;
  }
  put(object: Obj) {
    this.objects.set(object.id, object);
    return object;
  }
  get(id: string) {
    return this.objects.get(id)!;
  }

  createSession(form: Obj) {
    const id = this.id("cs");
    return this.put({
      id, object: "checkout.session", mode: form.mode, metadata: form.metadata ?? {}, payment_status: "unpaid", status: "open",
      created: seconds(), customer: null, payment_intent: null, subscription: null, success_url: form.success_url, cancel_url: form.cancel_url,
      line_items_sent: form.line_items, currency: "usd", amount_subtotal: this.prices[form.line_items?.[0]?.price] ?? null, amount_total: this.prices[form.line_items?.[0]?.price] ?? null, subscription_metadata: form.subscription_data?.metadata, payment_metadata: form.payment_intent_data?.metadata, url: `http://localhost:${this.port}/pay/${id}`,
    });
  }

  private payment(metadata: Obj = {}, created = seconds()) {
    const charge = this.put({ id: this.id("ch"), object: "charge", created, refunded: false });
    const intent = this.put({ id: this.id("pi"), object: "payment_intent", amount: 900, currency: "usd", metadata, latest_charge: charge.id });
    charge.payment_intent = intent.id;
    return intent;
  }

  pay(sessionId: string) {
    const session = this.get(sessionId);
    session.payment_status = "paid";
    session.status = "complete";
    if (session.mode === "payment") session.payment_intent = this.payment(session.payment_metadata).id;
    else {
      session.customer = this.id("cus");
      const sub = this.put({
        id: this.id("sub"), object: "subscription", status: "active", customer: session.customer, metadata: session.subscription_metadata ?? {},
        cancel_at_period_end: false, cancel_at: null, latest_invoice: null,
        items: { object: "list", data: [{ id: this.id("si"), current_period_start: seconds(), current_period_end: seconds() + 30 * 86400 }] },
      });
      session.subscription = sub.id;
      this.invoice(sub);
    }
    return this.event("checkout.session.completed", session);
  }

  /** Adds a paid invoice to a subscription, as a renewal does. */
  invoice(sub: Obj) {
    const invoice = this.put({ id: this.id("in"), object: "invoice", amount_due: 1500, currency: "usd", next_payment_attempt: null, parent: { type: "subscription_details", subscription_details: { subscription: sub.id } } });
    const intent = this.payment();
    this.put({ id: this.id("inpay"), object: "invoice_payment", status: "paid", invoice: invoice.id, payment: { type: "payment_intent", payment_intent: intent.id } });
    sub.latest_invoice = invoice.id;
    return invoice;
  }

  chargeOf(id: string) {
    const object = this.get(id);
    if (object.object === "checkout.session") return this.get(this.get(object.payment_intent).latest_charge);
    const payment = [...this.objects.values()].find((o) => o.object === "invoice_payment" && o.invoice === object.latest_invoice)!;
    return this.get(this.get(payment.payment.payment_intent).latest_charge);
  }

  event(type: string, object: Obj) {
    const event = { id: this.id("evt"), object: "event", type, created: seconds(), data: { object: structuredClone(object) } };
    this.events.push(event);
    return event;
  }

  signed(event: Obj, timestamp = seconds()) {
    const payload = JSON.stringify(event);
    return { payload, signature: signer.webhooks.generateTestHeaderString({ payload, secret, timestamp }) };
  }

  async deliver(event: Obj) {
    if (!this.webhookUrl) return;
    const { payload, signature } = this.signed(event);
    await fetch(this.webhookUrl, { method: "POST", body: payload, headers: { "stripe-signature": signature } });
  }

  private expand(object: Obj, paths: string[]): Obj {
    const copy = structuredClone(object);
    for (const path of paths) {
      let at = copy;
      for (const part of path.split(".")) {
        if (typeof at[part] === "string") at[part] = structuredClone(this.get(at[part]));
        at = at[part] ?? {};
      }
    }
    return copy;
  }

  private answer(method: string, path: string, params: Obj): [number, Obj] {
    const list = (data: Obj[]): [number, Obj] => [200, { object: "list", data, has_more: false }];
    const all = [...this.objects.values()];
    if (method === "POST" && path === "/v1/checkout/sessions") return [200, this.createSession(params)];
    if (method === "POST" && path === "/v1/billing_portal/sessions")
      return [200, { id: "bps_1", object: "billing_portal.session", url: `http://localhost:${this.port}/portal?customer=${params.customer}` }];
    if (path === "/v1/customers") return list(all.filter((o) => o.object === "customer" && o.email === params.email));
    if (path === "/v1/subscriptions") return list(all.filter((o) => o.object === "subscription" && o.customer === params.customer && o.status !== "canceled"));
    if (path === "/v1/checkout/sessions" && params.customer_details)
      return list(all.filter((o) => o.object === "checkout.session" && o.status === params.status && o.customer_details?.email === params.customer_details.email));
    if (path === "/v1/checkout/sessions") return list(all.filter((o) => o.object === "checkout.session" && o.payment_intent === params.payment_intent));
    if (path === "/v1/invoice_payments")
      return list(all.filter((o) => o.object === "invoice_payment" && (params.invoice ? o.invoice === params.invoice : o.payment.payment_intent === params.payment?.payment_intent)));
    const found = this.objects.get(path.split("/").pop()!);
    if (!found) return [404, { error: { type: "invalid_request_error", code: "resource_missing", message: "No such object" } }];
    return [200, this.expand(found, Object.values(params.expand ?? {}))];
  }

  async start(port = 0) {
    this.server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString();
      const url = new URL(request.url!, "http://localhost");
      this.requests.push(`${request.method} ${url.pathname}${url.search} ${body}`);
      const html = (text: string) => response.writeHead(200, { "Content-Type": "text/html" }).end(`<!doctype html><title>Test Stripe</title>${text}`);
      if (url.pathname.startsWith("/pay/")) {
        const session = this.get(url.pathname.split("/").pop()!);
        if (request.method === "POST") {
          await this.deliver(this.pay(session.id));
          return response.writeHead(303, { Location: session.success_url.replace("{CHECKOUT_SESSION_ID}", session.id) }).end();
        }
        return html(`<h1>Test checkout</h1><form method="post"><button>Pay</button></form><a href="${session.cancel_url}">Back</a>`);
      }
      if (url.pathname === "/portal") return html("<h1>Test portal</h1>");
      if (url.pathname === "/requests") return response.writeHead(200).end(JSON.stringify(this.requests));
      if (url.pathname === "/refund") {
        const charge = this.chargeOf(url.searchParams.get("id")!);
        charge.refunded = true;
        await this.deliver(this.event("charge.refunded", charge));
        return response.writeHead(200).end("ok");
      }
      const [status, json] = this.answer(request.method!, url.pathname, parseForm(body || url.search.slice(1)));
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
    });
    await new Promise<void>((ready) => this.server!.listen(port, ready));
    this.port = (this.server.address() as { port: number }).port;
    return this;
  }
  stop() {
    this.server?.close();
  }
}

/** Stripe sends nested values as a[b][c]=d. */
function parseForm(text: string): Obj {
  const out: Obj = {};
  for (const [name, value] of new URLSearchParams(text)) {
    const keys = name.split(/[[\]]+/).filter(Boolean);
    let at = out;
    keys.slice(0, -1).forEach((key) => (at = at[key] ??= {}));
    at[keys.at(-1)!] = value;
  }
  return out;
}

// Started directly for the browser tests: node tests/fake-stripe.ts <port> <webhook address>
if (process.argv[1]?.endsWith("fake-stripe.ts")) {
  const fake = new FakeStripe();
  fake.webhookUrl = process.argv[3];
  await fake.start(Number(process.argv[2]));
}
