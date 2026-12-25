import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "out/**", ".netlify/**", "convex/_generated/**", "next-env.d.ts", "playwright-report/**", "test-results/**"] },
  {
    // Privacy rule: nothing about a visitor's file may reach a log.
    files: ["src/**/*.{ts,tsx}"],
    rules: { "no-console": "error" },
  },
  {
    // Privacy rule: processing code has no business touching the network.
    files: ["src/lib/csv/**", "src/lib/tools/**", "src/lib/worker/**", "src/lib/recipes/**", "src/lib/json/**", "src/lib/edi/**"],
    rules: {
      "no-restricted-globals": ["error", "fetch", "XMLHttpRequest", "WebSocket", "EventSource"],
    },
  },
];
export default config;
