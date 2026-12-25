import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { securityHeaders } from "../../security-headers";

it("netlify.toml matches security-headers.ts, including the worker's network block", () => {
  const blocks = readFileSync("netlify.toml", "utf8").split("[[headers]]").slice(1);
  const values = Object.fromEntries(
    blocks.map((block) => {
      const pairs = [...block.matchAll(/^\s*([\w-]+) = "(.*)"$/gm)].map((m) => [m[1], m[2]]);
      return [Object.fromEntries(pairs).for, Object.fromEntries(pairs.filter(([k]) => k !== "for" && k !== "Cache-Control"))];
    }),
  );
  const { page, about, script } = securityHeaders(false);
  expect(values).toEqual({ "/*": page, "/about": about, "/_next/static/*": script });
  expect(script["Content-Security-Policy"]).toContain("connect-src 'none'");
});
