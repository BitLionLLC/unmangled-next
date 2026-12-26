import { POST as checkout } from "../../src/app/api/checkout/route.api";
import { POST as contactEmail } from "../../src/app/api/contact/email/route.api";
import { POST as contact } from "../../src/app/api/contact/route.api";
import { POST as activate } from "../../src/app/api/license/activate/route.api";
import { POST as claim } from "../../src/app/api/license/claim/route.api";
import { POST as recover } from "../../src/app/api/license/recover/route.api";
import { POST as portal } from "../../src/app/api/portal/route.api";
import { serve } from "../../src/server/routes";

/** What makes work at Stripe or Google, sends email, or takes a guess at a key. */
export default serve({
  checkout, contact, "contact/email": contactEmail, "license/activate": activate, "license/claim": claim, "license/recover": recover, portal,
});

export const config = {
  path: [
    "/api/checkout", "/api/contact", "/api/contact/email", "/api/license/activate", "/api/license/claim", "/api/license/recover", "/api/portal",
  ],
  // For each visitor. The page after checkout asks up to 10 times in 30 seconds.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
