/// <reference types="vite/client" />
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConvexHttpClient } from "convex/browser";
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { convexStore, folderStore, type Store } from "@/server/store";
import schema from "../../convex/schema";

const SECRET = "only-for-tests-only-for-tests-only-for-tests";
const modules = import.meta.glob("../../convex/**/*.*s");
/** The mock runs the real functions. Its types are looser than the client's, hence the cast. */
const fakeConvex = () => convexTest(schema, modules) as unknown as ConvexHttpClient;
const pass = { plan: "pass", ref: "cs_test_1", customer: null, status: "active", until: 123 } as const;

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("CONVEX_SERVER_SECRET", SECRET);
});

// The browser tests use the folder, and the real site uses Convex. Both must behave the same.
const stores: [string, () => Promise<Store>][] = [
  ["Convex", async () => convexStore(fakeConvex(), SECRET, false)],
  ["folder", async () => folderStore(await mkdtemp(join(tmpdir(), "store-")))],
];

describe.each(stores)("%s store", (_, make) => {
  it("saves a purchase, and updates it without losing its key count", async () => {
    const store = await make();
    expect(await store.getPurchase(pass.ref)).toBeNull();
    expect(await store.savePurchase(pass)).toEqual({ ...pass, keys: 0 });
    expect(await store.addKey(pass.ref, "hash-1", 5)).toBe(true);
    expect(await store.savePurchase({ ...pass, status: "refunded", until: 0 })).toEqual({ ...pass, status: "refunded", until: 0, keys: 1 });
    expect(await store.getPurchase(pass.ref)).toEqual({ ...pass, status: "refunded", until: 0, keys: 1 });
  });

  it("finds a purchase by key and stops at the key limit", async () => {
    const store = await make();
    expect(await store.addKey("missing", "hash-0", 5)).toBe(false);
    await store.savePurchase(pass);
    expect(await store.addKey(pass.ref, "hash-1", 1)).toBe(true);
    expect(await store.addKey(pass.ref, "hash-2", 1)).toBe(false);
    expect(await store.findByKey("hash-1")).toEqual({ ...pass, keys: 1 });
    expect(await store.findByKey("hash-2")).toBeNull();
  });

  it("replaces a lost key by dropping the oldest, but not twice in a row", async () => {
    const store = await make();
    expect(await store.replaceKey("missing", "hash-0", 2, 0)).toBe(false);
    await store.savePurchase(pass);
    for (const hash of ["hash-1", "hash-2"]) await store.addKey(pass.ref, hash, 2);
    expect(await store.replaceKey(pass.ref, "hash-3", 2, 60_000)).toBe(true);
    expect(await store.replaceKey(pass.ref, "hash-4", 2, 60_000)).toBe(false);
    expect(await store.findByKey("hash-1")).toBeNull();
    for (const hash of ["hash-2", "hash-3"]) expect(await store.findByKey(hash)).toEqual({ ...pass, keys: 2 });
    expect(await store.findByKey("hash-4")).toBeNull();
    // Still remembered after the purchase is updated.
    expect(await store.savePurchase(pass)).toEqual({ ...pass, keys: 2 });
    expect(await store.replaceKey(pass.ref, "hash-5", 2, 60_000)).toBe(false);
  });

  it("remembers handled webhooks", async () => {
    const store = await make();
    expect(await store.hasEvent("evt_1")).toBe(false);
    await store.addEvent("evt_1");
    await store.addEvent("evt_1");
    expect(await store.hasEvent("evt_1")).toBe(true);
  });
});

describe.each(stores)("%s store: recipes", (_, make) => {
  const recipe = (n: number) => ({ id: `id-${n}`, name: `Recipe ${n}`, body: "{}" });
  it("keeps them in order, replaces by ID, and stops at the limit", async () => {
    const store = await make();
    expect(await store.listRecipes("sub_1")).toEqual([]);
    for (const n of [2, 1]) expect(await store.saveRecipe("sub_1", recipe(n), 2)).toBe(true);
    expect(await store.saveRecipe("sub_1", recipe(3), 2)).toBe(false);
    expect(await store.saveRecipe("sub_1", { ...recipe(2), name: "New name" }, 2)).toBe(true);
    expect(await store.listRecipes("sub_1")).toEqual([{ ...recipe(2), name: "New name" }, recipe(1)]);
  });
  it("never touches another subscription's", async () => {
    const store = await make();
    await store.saveRecipe("sub_1", recipe(1), 5);
    await store.saveRecipe("sub_2", recipe(1), 5);
    await store.deleteRecipes("sub_2", ["id-1", "id-9"]);
    expect(await store.listRecipes("sub_1")).toEqual([recipe(1)]);
    expect(await store.listRecipes("sub_2")).toEqual([]);
  });
});

describe("Convex access", () => {
  it("refuses every function without the right secret", async () => {
    const t = fakeConvex();
    await convexStore(t, SECRET, false).savePurchase(pass);
    for (const wrong of ["", "x", `${SECRET}x`, SECRET.replace("o", "0")]) {
      const store = convexStore(t, wrong, false);
      const calls = [
        store.getPurchase(pass.ref), store.savePurchase(pass), store.addKey(pass.ref, "h", 5), store.replaceKey(pass.ref, "h", 5, 0),
        store.findByKey("h"), store.hasEvent("evt_1"), store.addEvent("evt_1"),
        store.listRecipes("s"), store.saveRecipe("s", { id: "i", name: "n", body: "{}" }, 5), store.deleteRecipes("s", ["i"]),
      ];
      expect(calls).toHaveLength(Object.keys(store).length);
      for (const call of calls) await expect(call).rejects.toThrow("Not allowed");
    }
  });

  it("refuses everyone when the deployment's own secret is missing or short", async () => {
    for (const weak of ["", "short"]) {
      vi.stubEnv("CONVEX_SERVER_SECRET", weak);
      await expect(convexStore(fakeConvex(), weak, false).getPurchase("x")).rejects.toThrow();
    }
  });

  it("keeps test and live purchases apart", async () => {
    const t = fakeConvex();
    const test = convexStore(t, SECRET, false);
    await test.savePurchase(pass);
    await test.addKey(pass.ref, "hash-1", 5);
    const live = convexStore(t, SECRET, true);
    expect(await live.getPurchase(pass.ref)).toBeNull();
    expect(await live.findByKey("hash-1")).toBeNull();
    await test.saveRecipe("sub_1", { id: "i", name: "n", body: "{}" }, 5);
    expect(await live.listRecipes("sub_1")).toEqual([]);
  });
});
