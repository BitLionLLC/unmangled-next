import { syncCheckout } from "@/server/entitlements";
import { licenseSecret, stripe } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { kv } from "@/server/kv";
import { issueKey, issueToken, refusal } from "@/server/license";

/** Runs when a buyer returns. Asks Stripe directly, so it works even if the webhook is late. */
export const POST = endpoint("claim", ["session"], async ({ session }) => {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(session)) throw new RequestError("That checkout link isn’t valid.");
  const store = kv();
  const entitlement = await syncCheckout(stripe(), store, session).catch((error: { code?: string }) => {
    if (error.code === "resource_missing") return null;
    throw error;
  });
  if (!entitlement) throw new RequestError("We couldn’t find that payment.", 422);
  const reason = refusal(entitlement);
  if (reason) throw new RequestError(reason, entitlement.status === "pending" ? 409 : 410);
  return { ...issueToken(entitlement, licenseSecret()), key: await issueKey(store, entitlement) };
});
