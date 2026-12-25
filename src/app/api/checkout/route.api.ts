import { toolList } from "@/config/tools";
import { APP_TAG } from "@/server/entitlements";
import { isTestMode, SetupError, stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { advertised, priceId } from "@/server/prices";

export const POST = endpoint("checkout", ["plan", "from"], async ({ plan, from }, origin) => {
  if (plan !== "pass" && plan !== "pro") throw new RequestError("Choose a pass or Pro.");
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
});
