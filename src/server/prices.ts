import { site } from "@/config/site";
import type { Plan } from "./entitlements";

/**
 * The prices set up in Stripe, which bring their product's name, description, and image to
 * the checkout page. These IDs aren't secret. The amounts must match `src/config/site.ts`.
 */
const priceIds = {
  test: { pass: "price_1UqP6cKTiWhpJMC5Fd2vqtsv", pro: "price_1UqP7DKTiWhpJMC5HmILIwp3" },
  live: { pass: "price_1UqP7MKTiWhpJMC505KzhmUd", pro: "price_1UqP7KKTiWhpJMC5cQFpAtOD" },
} as const;

export const priceId = (plan: Plan, testMode: boolean) => priceIds[testMode ? "test" : "live"][plan];

/** What the site tells the visitor they will pay, in the form Stripe uses. */
export const advertised = (plan: Plan) => ({
  amount: Math.round(site[plan].priceUsd * 100),
  currency: site.currency.toLowerCase(),
});
