import { site } from "@/config/site";
import { toolList } from "@/config/tools";
import { APP_TAG } from "@/server/entitlements";
import { stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";

export const POST = endpoint("checkout", ["plan", "from"], async ({ plan, from }, origin) => {
  if (plan !== "pass" && plan !== "pro") throw new RequestError("Choose a pass or Pro.");
  // Only a known page address is accepted, so nothing else can reach Stripe or a URL.
  const back = toolList.some((tool) => `/${tool.slug}` === from) ? from : "/pricing";
  const metadata = { app: APP_TAG };
  const price = plan === "pass" ? site.pass.priceUsd : site.pro.priceUsd;
  const name = plan === "pass" ? `${site.name} ${site.pass.hours}-hour pass` : `${site.name} Pro`;
  const session = await stripe().checkout.sessions.create({
    mode: plan === "pass" ? "payment" : "subscription",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: site.currency.toLowerCase(),
          unit_amount: Math.round(price * 100),
          product_data: { name },
          ...(plan === "pro" && { recurring: { interval: "month" as const } }),
        },
      },
    ],
    metadata,
    ...(plan === "pro" && { subscription_data: { metadata } }),
    success_url: `${origin}/checkout/done?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${back}`,
  });
  if (!session.url) throw new Error("No checkout address");
  return { url: session.url };
});
