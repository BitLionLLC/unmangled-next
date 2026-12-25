import Stripe from "stripe";

/** Thrown when a setting is missing. The visitor sees a plain message; the log names the setting. */
export class SetupError extends Error {}

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new SetupError(`${name} is not set`);
  return value;
}

export const licenseSecret = () => {
  const secret = need("LICENSE_SECRET");
  if (secret.length < 32) throw new SetupError("LICENSE_SECRET must be at least 32 characters");
  return secret;
};
export function convexSettings() {
  // `npx convex dev` saves the address under the second name.
  const url = process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new SetupError("CONVEX_URL is not set");
  return { url, secret: need("CONVEX_SERVER_SECRET") };
}
export const smtpSettings = () => ({ user: need("SMTP_USER"), pass: need("SMTP_PASS") });
export const recaptchaSecret = () => need("RECAPTCHA_SECRET_KEY");
export const webhookSecret = () => need("STRIPE_WEBHOOK_SECRET");

function stripeKey() {
  const key = need("STRIPE_SECRET_KEY");
  if (!/^(sk|rk)_test_/.test(key) && process.env.STRIPE_ALLOW_LIVE !== "1")
    throw new SetupError("STRIPE_SECRET_KEY is not a test key. Set STRIPE_ALLOW_LIVE=1 to take real payments");
  return key;
}

export const isTestMode = () => stripeKey().includes("_test_");

export function stripe(): Stripe {
  const key = stripeKey();
  // Browser tests point this at a stand-in Stripe. Ignored with a live key.
  const stub = isTestMode() ? process.env.STRIPE_STUB_PORT : undefined;
  return new Stripe(key, {
    maxNetworkRetries: 2,
    timeout: 15_000,
    telemetry: false,
    ...(stub && { host: "127.0.0.1", port: Number(stub), protocol: "http" as const }),
  });
}
