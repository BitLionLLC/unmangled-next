import { existsSync } from "node:fs";
import { glob } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import * as api from "../../netlify/functions/api.mjs";
import * as guarded from "../../netlify/functions/guarded.mjs";
import * as webhook from "../../netlify/functions/webhook.mjs";

const functions = [api, guarded, webhook];

describe("Netlify functions", () => {
  it("serve every endpoint once, at the address of its file", async () => {
    const files: string[] = [];
    for await (const file of glob("src/app/api/**/route.api.ts")) files.push(file.replace(/^src\/app|\/route\.api\.ts$/g, ""));
    const paths = functions.flatMap((f) => f.config.path);
    expect(paths.toSorted()).toEqual(files.toSorted());
    for (const f of functions)
      for (const path of [f.config.path].flat()) {
        expect(existsSync(`src/app${path}/route.api.ts`)).toBe(true);
        // A GET is refused by the endpoint's own address, so 405 proves the address is known.
        expect((await f.default(new Request(`https://site.test${path}`))).status, path).toBe(405);
        expect((await f.default(new Request("https://site.test/api/none", { method: "POST" }))).status).toBe(404);
      }
  });

  it("limit everything but Stripe, within what Netlify's free plan allows", () => {
    const limited = functions.filter((f) => "rateLimit" in f.config);
    expect(limited).toEqual([api, guarded]);
    for (const f of [api, guarded]) expect(f.config.rateLimit.windowSize).toBeLessThanOrEqual(180);
  });
});
