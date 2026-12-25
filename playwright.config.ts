import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 3210;
const stripePort = 3212; // Also in tests/e2e/guard.ts.

// Tests run against the production build, because that is where the strict security policy lives.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: true,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /large\.spec\.ts/ },
    // Measures pauses, so it runs alone, after the others.
    { name: "large", use: { ...devices["Desktop Chrome"] }, testMatch: /large\.spec\.ts/, dependencies: ["desktop", "phone"] },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /pages\.spec\.ts/ },
  ],
  webServer: [
    {
      command: `node tests/fake-stripe.ts ${stripePort} http://localhost:${port}/api/stripe-webhook`,
      url: `http://localhost:${stripePort}/requests`,
    },
    {
      // E2E_PREBUILT=1 skips the build. Use it only right after `npm run build:e2e`.
      command: `${process.env.E2E_PREBUILT ? "" : "npm run build && "}npm start -- --port ${port}`,
      url: `http://localhost:${port}`,
      env: {
        NEXT_PUBLIC_CHECKOUT: "1",
        NEXT_PUBLIC_SITE_URL: "https://unmangled.com", // Whatever .env.local says.
        NEXT_TELEMETRY_DISABLED: "1",
        STRIPE_SECRET_KEY: "sk_test_not_real",
        STRIPE_WEBHOOK_SECRET: "whsec_test_only",
        STRIPE_STUB_PORT: String(stripePort),
        LICENSE_SECRET: "only-for-tests-only-for-tests-only-for-tests",
        STORE_DIR: mkdtempSync(join(tmpdir(), "licenses-")),
      },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
