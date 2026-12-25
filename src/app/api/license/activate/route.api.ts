import { licenseSecret } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { kv } from "@/server/kv";
import { findByKey, issueToken, refusal } from "@/server/license";

/** Exchanges a license key for a token on another device. */
export const POST = endpoint("activate", ["key"], async ({ key }) => {
  const entitlement = await findByKey(kv(), key);
  const reason = refusal(entitlement);
  if (reason) throw new RequestError(reason, 410);
  return issueToken(entitlement!, licenseSecret());
});
