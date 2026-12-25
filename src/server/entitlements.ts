import type Stripe from "stripe";
import { site } from "@/config/site";
import type { Kv } from "./kv";

export type Plan = "pass" | "pro";
export type Status = "active" | "past_due" | "pending" | "ended" | "refunded";

/** What one purchase allows. Holds no name, email, or card details. */
export interface Entitlement {
  plan: Plan;
  /** Checkout session ID for a pass, subscription ID for Pro. */
  ref: string;
  customer: string | null;
  status: Status;
  /** Access ends at this time, in milliseconds. */
  until: number;
  keys: number;
}

export const APP_TAG = "unmangled";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

export const isAllowed = (e: Entitlement, now = Date.now()) =>
  (e.status === "active" || e.status === "past_due") && e.until > now;

/**
 * Every change is handled the same way: ask Stripe for the current state and store that.
 * Repeated, late, or out-of-order webhooks therefore all end at the same correct answer.
 */
async function save(kv: Kv, fresh: Omit<Entitlement, "keys">): Promise<Entitlement> {
  const old = await kv.get<Entitlement>(`ent/${fresh.ref}`);
  const next = { ...fresh, keys: old?.keys ?? 0 };
  await kv.set(`ent/${fresh.ref}`, next);
  return next;
}

/** Returns null when the checkout isn't one of ours. */
export async function syncCheckout(stripe: Stripe, kv: Kv, sessionId: string): Promise<Entitlement | null> {
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
  if (session.metadata?.app !== APP_TAG) return null;
  if (session.mode === "subscription") {
    const subscription = idOf(session.subscription);
    if (subscription) return syncSubscription(stripe, kv, subscription);
    return { plan: "pro", ref: session.id, customer: null, status: "pending", until: 0, keys: 0 };
  }
  const base = { plan: "pass" as const, ref: session.id, customer: idOf(session.customer) };
  if (session.payment_status !== "paid") return save(kv, { ...base, status: "pending", until: 0 });
  const payment = session.payment_intent as Stripe.PaymentIntent | null;
  const charge = payment?.latest_charge as Stripe.Charge | null | undefined;
  if (charge?.refunded) return save(kv, { ...base, status: "refunded", until: 0 });
  // The 24 hours start when the payment went through, not when the page was opened.
  const until = (charge?.created ?? session.created) * 1000 + site.pass.hours * HOUR;
  return save(kv, { ...base, status: "active", until });
}

export async function syncSubscription(stripe: Stripe, kv: Kv, id: string): Promise<Entitlement | null> {
  const subscription = await stripe.subscriptions.retrieve(id);
  if (subscription.metadata?.app !== APP_TAG) return null;
  const base = { plan: "pro" as const, ref: subscription.id, customer: idOf(subscription.customer) };
  const item = subscription.items.data[0];
  switch (subscription.status) {
    case "active":
    case "trialing": {
      const invoice = idOf(subscription.latest_invoice);
      if (invoice && (await invoiceRefunded(stripe, invoice))) return save(kv, { ...base, status: "refunded", until: 0 });
      // Stripe can take an hour or so to charge a renewal, so allow a day unless it's ending.
      const ending = subscription.cancel_at_period_end || subscription.cancel_at !== null;
      const until = item.current_period_end * 1000 + (ending ? 0 : DAY);
      return save(kv, { ...base, status: "active", until });
    }
    case "past_due":
      return save(kv, { ...base, status: "past_due", until: item.current_period_start * 1000 + site.pro.graceDays * DAY });
    case "incomplete":
      return save(kv, { ...base, status: "pending", until: 0 });
    default:
      return save(kv, { ...base, status: "ended", until: 0 });
  }
}

/** Only a full refund ends access. */
async function invoiceRefunded(stripe: Stripe, invoice: string): Promise<boolean> {
  const payments = await stripe.invoicePayments.list({ invoice, status: "paid", limit: 10 });
  for (const { payment } of payments.data) {
    const id = idOf(payment.payment_intent);
    if (!id) continue;
    const intent = await stripe.paymentIntents.retrieve(id, { expand: ["latest_charge"] });
    if ((intent.latest_charge as Stripe.Charge | null)?.refunded) return true;
  }
  return false;
}

async function syncPayment(stripe: Stripe, kv: Kv, paymentIntent: string) {
  const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
  if (sessions.data[0]) return void (await syncCheckout(stripe, kv, sessions.data[0].id));
  const payments = await stripe.invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: paymentIntent },
    limit: 1,
  });
  const invoiceId = idOf(payments.data[0]?.invoice);
  if (!invoiceId) return;
  await syncInvoice(stripe, kv, await stripe.invoices.retrieve(invoiceId));
}

async function syncInvoice(stripe: Stripe, kv: Kv, invoice: Stripe.Invoice) {
  const subscription = idOf(invoice.parent?.subscription_details?.subscription);
  if (subscription) await syncSubscription(stripe, kv, subscription);
}

/** Subscribe the Stripe webhook to exactly these. */
export const webhookEvents = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
] as const;

export async function handleEvent(stripe: Stripe, kv: Kv, event: Stripe.Event): Promise<"done" | "duplicate"> {
  const marker = `event/${event.id}`;
  if (await kv.get(marker)) return "duplicate";
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
      await syncCheckout(stripe, kv, event.data.object.id);
      break;
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncSubscription(stripe, kv, event.data.object.id);
      break;
    case "invoice.paid":
    case "invoice.payment_failed":
      await syncInvoice(stripe, kv, event.data.object);
      break;
    case "charge.refunded": {
      const payment = idOf(event.data.object.payment_intent);
      if (payment) await syncPayment(stripe, kv, payment);
      break;
    }
    default:
      break;
  }
  // Marked only after success, so an event that failed is handled again when Stripe retries.
  await kv.set(marker, { at: Date.now() });
  return "done";
}
