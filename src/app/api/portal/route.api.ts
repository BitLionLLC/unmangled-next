import type { Entitlement } from "@/server/entitlements";
import { licenseSecret, stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { kv } from "@/server/kv";
import { readToken } from "@/server/license";

/** Opens Stripe's page for changing a card, seeing invoices, or canceling. */
export const POST = endpoint("portal", ["token"], async ({ token }, origin) => {
  const body = readToken(token, licenseSecret());
  const entitlement = body?.plan === "pro" ? await kv().get<Entitlement>(`ent/${body.ref}`) : null;
  // Works after a failed payment or refund too: that's when people need it most.
  if (!entitlement?.customer) throw new RequestError("There’s no Pro subscription on this device.", 422);
  const session = await stripe().billingPortal.sessions.create({
    customer: entitlement.customer,
    return_url: `${origin}/pricing`,
  });
  return { url: session.url };
});
