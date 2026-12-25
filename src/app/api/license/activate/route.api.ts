import { licenseSecret } from "@/server/env";
import { endpoint, RequestError } from "@/server/http";
import { findByKey, issueToken, refusal } from "@/server/license";
import { store } from "@/server/store";

/** Exchanges a license key for a token on another device. */
export const POST = endpoint("activate", ["key"], async ({ key }) => {
  const entitlement = await findByKey(store(), key);
  const reason = refusal(entitlement);
  if (reason) throw new RequestError(reason, 410);
  return issueToken(entitlement!, licenseSecret());
});
