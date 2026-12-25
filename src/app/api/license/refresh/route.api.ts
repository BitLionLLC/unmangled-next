import type { Entitlement } from "@/server/entitlements";
import { licenseSecret } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { kv } from "@/server/kv";
import { issueToken, readToken, refusal } from "@/server/license";

/** Swaps a token for a newer one, or refuses if the purchase has ended or been refunded. */
export const POST = endpoint("refresh", ["token"], async ({ token }) => {
  const body = readToken(token, licenseSecret());
  if (!body) throw new RequestError("This license has expired. Enter your license key again.", 410);
  const entitlement = await kv().get<Entitlement>(`ent/${body.ref}`);
  const reason = refusal(entitlement);
  if (reason) throw new RequestError(reason, 410);
  return issueToken(entitlement!, licenseSecret());
});
