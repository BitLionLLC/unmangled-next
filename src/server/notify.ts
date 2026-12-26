import { createTransport } from "nodemailer";
import type Stripe from "stripe";
import { site } from "@/config/site";
import { smtpSettings } from "./env";
import { report } from "./http";

/**
 * Who hears about sales and gets contact messages. Kept out of `src/config`, which is sent to every
 * visitor. The About page gets it from the server, after a robot check.
 */
export const OWNER = "grant@thebitlion.com";

export interface Notice {
  subject: string;
  text: string;
}

function money(amount: number, currency: string) {
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency });
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

const endings: Record<string, string> = {
  cancellation_requested: "It was canceled.",
  payment_failed: "Stripe gave up on collecting a failed payment.",
  payment_disputed: "A payment was disputed.",
};

/**
 * The email an event deserves, or null for none. Call it only for this app's events. The buyer's
 * name and email address are left out on purpose: the privacy page says only Stripe handles them.
 */
export function noticeFor(event: Stripe.Event): Notice | null {
  const notice = (title: string, lines: string[], page: string): Notice => ({
    subject: `${event.livemode ? "" : "[Test] "}${site.name}: ${title}`,
    text: [...lines, "", `https://dashboard.stripe.com/${event.livemode ? "" : "test/"}${page}`].join("\n"),
  });
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      // Slow payment methods complete the checkout first and pay later, which sends the second event.
      if (session.payment_status === "unpaid") return null;
      const paid = `Paid: ${money(session.amount_total ?? 0, session.currency ?? site.currency)}`;
      const id = (value: string | { id: string } | null) => (typeof value === "string" ? value : value?.id);
      if (session.mode === "subscription")
        return notice("Pro subscription started", ["Someone subscribed to Pro.", paid], `subscriptions/${id(session.subscription)}`);
      const payment = id(session.payment_intent);
      return notice("pass purchased", [`Someone bought a ${site.pass.hours}-hour pass.`, paid], payment ? `payments/${payment}` : "payments");
    }
    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      const reason = endings[subscription.cancellation_details?.reason ?? ""];
      return notice("Pro subscription ended", ["A Pro subscription has ended.", ...(reason ? [reason] : [])], `subscriptions/${subscription.id}`);
    }
    case "invoice.payment_failed": {
      const invoice = event.data.object;
      const next = invoice.next_payment_attempt;
      return notice(
        "Pro payment failed",
        [
          "A payment for a Pro subscription failed.",
          `Amount due: ${money(invoice.amount_due, invoice.currency)}`,
          next ? `Stripe will try again on ${day(next)}.` : "Stripe has no further attempt planned.",
        ],
        `invoices/${invoice.id}`,
      );
    }
    case "payment_intent.payment_failed": {
      const payment = event.data.object;
      const why = payment.last_payment_error?.decline_code ?? payment.last_payment_error?.code;
      return notice(
        "pass payment failed",
        [`A payment for a ${site.pass.hours}-hour pass failed.`, `Amount: ${money(payment.amount, payment.currency)}`, ...(why ? [`Reason from Stripe: ${why}`] : [])],
        `payments/${payment.id}`,
      );
    }
    default:
      return null;
  }
}

/** Emails the owner, unless `to` names someone else. Throws when it can't. */
export async function deliver(mail: Notice & { to?: string; replyTo?: { name: string; address: string } }): Promise<void> {
  const { user, pass } = smtpSettings();
  const transport = createTransport({
    host: "smtp.gmail.com", // thebitlion.com's mail is on Google Workspace.
    port: 465,
    secure: true,
    auth: { user, pass },
    // Stripe or a visitor is waiting for an answer, so give up quickly.
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 5_000,
  });
  await transport.sendMail({ from: { name: site.name, address: user }, to: OWNER, ...mail });
}

/**
 * Never throws. A mail problem must not make the webhook fail: Stripe would keep retrying, and
 * eventually switch off the endpoint that licenses depend on. The log says what went wrong.
 */
export async function sendNotice(notice: Notice): Promise<void> {
  try {
    await deliver(notice);
  } catch (error) {
    report("notify", error);
  }
}
