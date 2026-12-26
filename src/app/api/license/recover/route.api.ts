import { licenseSecret, smtpSettings, stripe } from "@/server/env";
import { endpoint, readEmail, RequestError } from "@/server/http";
import { recover } from "@/server/recover";
import { store } from "@/server/store";

/**
 * Emails a new license key, and a link for canceling, to the address used at checkout. The answer
 * is always the same, so it doesn't tell anyone whether an address has bought something.
 */
export const POST = endpoint(
  "recover",
  ["email"],
  async ({ email }) => {
    const address = readEmail(email);
    if (!address) throw new RequestError("Enter the email address you used at checkout, such as name@example.com.", 422);
    // Missing settings must not depend on who asks either.
    smtpSettings();
    await recover(stripe(), store(), licenseSecret(), address);
    return { sent: true };
  },
  undefined,
  "Recovering a license isn’t set up on this site yet.",
);
