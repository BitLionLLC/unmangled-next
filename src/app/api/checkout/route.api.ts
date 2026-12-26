import { toolList } from "@/config/tools";
import { APP_TAG, isAllowed } from "@/server/entitlements";
import { isTestMode, licenseSecret, SetupError, stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { readToken } from "@/server/license";
import { advertised, priceId } from "@/server/prices";
import { store } from "@/server/store";

export const POST = endpoint("checkout", ["plan", "from", "token"], async ({ plan, from, token }, origin) => {
  if (plan !== "pass" && plan !== "pro") throw new RequestError("Choose a pass or Pro.");
  if (plan === "pro" && token) await refuseSecond(token);
  // Only a known page address is accepted, so nothing else can reach Stripe or a URL.
  const back = toolList.some((tool) => `/${tool.slug}` === from) ? from : "/pricing";
  const metadata = { app: APP_TAG };
  const session = await stripe().checkout.sessions.create({
    mode: plan === "pass" ? "payment" : "subscription",
    line_items: [{ quantity: 1, price: priceId(plan, isTestMode()) }],
    metadata,
    ...(plan === "pro" ? { subscription_data: { metadata } } : { payment_intent_data: { metadata } }),
    success_url: `${origin}/checkout/done?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${back}`,
  });
  // Nobody should be asked for a different amount than the one the site showed them.
  const { amount, currency } = advertised(plan);
  if (session.amount_subtotal !== amount || session.currency !== currency)
    throw new SetupError(`The ${plan} price in Stripe doesn't match src/config/site.ts`);
  if (!session.url) throw new Error("No checkout address");
  return { url: session.url };
}, undefined, undefined, ["token"]);

/** Stops a subscriber from paying twice. An unpaid renewal still counts: a new card fixes that one. */
async function refuseSecond(token: string) {
  const license = readToken(token, licenseSecret());
  const purchase = license?.plan === "pro" ? await store().getPurchase(license.ref) : null;
  if (purchase?.status === "past_due") throw new RequestError("You already have Pro, but its last payment didn’t go through. Choose “Manage subscription” to update your card.", 409);
  if (purchase && isAllowed(purchase)) throw new RequestError("You already have Pro. To change or cancel it, choose “Manage subscription”.", 409);
}
