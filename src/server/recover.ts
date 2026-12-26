import type Stripe from "stripe";
import { site } from "@/config/site";
import { APP_TAG, type Entitlement, isAllowed, syncCheckout, syncSubscription } from "./entitlements";
import { issueManageToken, MANAGE_HOURS, reissueKey } from "./license";
import { deliver } from "./notify";
import type { Store } from "./store";

const DAY = 86_400;
/** A pass lasts a day from payment, and slow payment methods can take a week or two. */
const PASS_AGE = 14 * DAY;
/** More purchases than one person has at a time. Bounds the work one request can cause. */
const MOST = 5;

/** Purchases made with an email address. Stripe has the address; this site never stores it. */
async function purchasesOf(stripe: Stripe, store: Store, email: string): Promise<Entitlement[]> {
  const passes = new Set<string>();
  const subscriptions = new Set<string>();
  // Stripe tells capitals apart, and people don't.
  for (const address of new Set([email, email.toLowerCase()])) {
    const [sessions, customers] = await Promise.all([
      stripe.checkout.sessions.list({ customer_details: { email: address }, status: "complete", limit: 100 }),
      // Finds a subscriber who has changed their address since.
      stripe.customers.list({ email: address, limit: 10 }),
    ]);
    for (const session of sessions.data) {
      if (session.metadata?.app !== APP_TAG) continue;
      const subscription = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      if (subscription) subscriptions.add(subscription);
      else if (session.mode === "payment" && session.created > Date.now() / 1000 - PASS_AGE) passes.add(session.id);
    }
    // Leaves out subscriptions that have ended.
    for (const { id } of customers.data)
      for (const subscription of (await stripe.subscriptions.list({ customer: id, limit: 10 })).data)
        if (subscription.metadata?.app === APP_TAG) subscriptions.add(subscription.id);
  }
  const found = await Promise.all([
    ...[...subscriptions].slice(0, MOST).map((id) => syncSubscription(stripe, store, id)),
    ...[...passes].slice(0, MOST).map((id) => syncCheckout(stripe, store, id)),
  ]);
  // Pro that is unpaid or refunded may still be renewing, so its owner needs a way to cancel it.
  return found.filter((e) => e !== null).filter((e) => isAllowed(e) || (e.plan === "pro" && (e.status === "past_due" || e.status === "refunded")));
}

/** Emails a buyer what they need to get back in, or to cancel. Does nothing for anyone else. */
export async function recover(stripe: Stripe, store: Store, secret: string, email: string): Promise<void> {
  const parts: string[] = [];
  for (const { plan, ref, customer } of await purchasesOf(stripe, store, email)) {
    const key = await reissueKey(store, ref);
    if (!key) continue; // An email went out moments ago.
    parts.push(`${plan === "pro" ? "Pro" : `${site.pass.hours}-hour pass`}\nLicense key: ${key}`);
    // The part after # is never sent to a server, so the link can't end up in a log.
    if (plan === "pro" && customer)
      parts.push(`Cancel, change your card, or see invoices (this link works for ${MANAGE_HOURS} hours):\n${site.url}/pricing#manage=${issueManageToken(ref, secret)}`);
  }
  if (!parts.length) return;
  await deliver({
    to: email,
    subject: `Your ${site.name} license`,
    text: [
      `Someone asked for the license bought with this email address.`,
      ...parts,
      `To use the key, enter it at ${site.url}/pricing. Devices that already have your license keep working.`,
      "If you didn’t ask for this, you can ignore it. Don’t forward this email, because anyone with the key can use your license.",
    ].join("\n\n"),
  });
}
