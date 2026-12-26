import { POST as webhook } from "../../src/app/api/stripe-webhook/route.api";
import { serve } from "../../src/server/routes";

/** No rate limit: Stripe sends many events from a few addresses, and each is checked by its signature. */
export default serve({ "stripe-webhook": webhook });

export const config = { path: "/api/stripe-webhook" };
