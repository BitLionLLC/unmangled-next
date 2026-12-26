import { licenseSecret, stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { readManageToken, readToken } from "@/server/license";
import { store } from "@/server/store";

/** Opens Stripe's page for changing a card, seeing invoices, or canceling. */
export const POST = endpoint("portal", ["token"], async ({ token }, origin) => {
  const license = readToken(token, licenseSecret());
  // Someone without their license comes here from a link we emailed them.
  const ref = license?.plan === "pro" ? license.ref : readManageToken(token, licenseSecret());
  if (!ref && token.startsWith("manage.")) throw new RequestError("This link has expired. Ask for a new email below.", 410);
  const entitlement = ref ? await store().getPurchase(ref) : null;
  // Works after a failed payment or refund too: that's when people need it most.
  if (!entitlement?.customer) throw new RequestError("There’s no Pro subscription on this device.", 422);
  const session = await stripe().billingPortal.sessions.create({
    customer: entitlement.customer,
    return_url: `${origin}/pricing`,
  });
  return { url: session.url };
});
