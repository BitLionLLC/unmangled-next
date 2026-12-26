import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import type { Entitlement } from "./entitlements";
import { convexSettings, isTestMode } from "./env";

/** A recipe as the server sees it: `body` is JSON that only the browser reads. */
export interface StoredRecipe {
  id: string;
  name: string;
  body: string;
}

/** Where licenses and saved recipes are kept. */
export interface Store {
  getPurchase(ref: string): Promise<Entitlement | null>;
  /** Replaces what's known about a purchase, keeping its count of license keys. */
  savePurchase(purchase: Omit<Entitlement, "keys">): Promise<Entitlement>;
  /** Links a key's hash to a purchase. False when it already has `max` keys. */
  addKey(ref: string, hash: string, max: number): Promise<boolean>;
  /** Adds a key even when there are `max`, by dropping the oldest. False if done less than `gap` milliseconds ago. */
  replaceKey(ref: string, hash: string, max: number, gap: number): Promise<boolean>;
  findByKey(hash: string): Promise<Entitlement | null>;
  hasEvent(id: string): Promise<boolean>;
  addEvent(id: string): Promise<void>;
  /** The recipes of one Pro subscription, oldest first. */
  listRecipes(ref: string): Promise<StoredRecipe[]>;
  /** Adds a recipe, or replaces the one with the same ID. False when there are already `max`. */
  saveRecipe(ref: string, recipe: StoredRecipe, max: number): Promise<boolean>;
  deleteRecipes(ref: string, ids: string[]): Promise<void>;
}

/** Convex, or a local folder when STORE_DIR is set (used by the tests, which run offline). */
export function store(): Store {
  if (process.env.STORE_DIR) return folderStore(process.env.STORE_DIR);
  const { url, secret } = convexSettings();
  return convexStore(new ConvexHttpClient(url, { logger: false }), secret, !isTestMode());
}

export function convexStore(client: Pick<ConvexHttpClient, "query" | "mutation">, secret: string, live: boolean): Store {
  const caller = { secret, live };
  return {
    getPurchase: (ref) => client.query(api.licenses.getPurchase, { ...caller, ref }),
    savePurchase: ({ plan, ref, customer, status, until }) =>
      client.mutation(api.licenses.savePurchase, { ...caller, purchase: { plan, ref, customer, status, until } }),
    addKey: (ref, hash, max) => client.mutation(api.licenses.addKey, { ...caller, ref, hash, max }),
    replaceKey: (ref, hash, max, gap) => client.mutation(api.licenses.replaceKey, { ...caller, ref, hash, max, gap }),
    findByKey: (hash) => client.query(api.licenses.findByKey, { ...caller, hash }),
    hasEvent: (eventId) => client.query(api.licenses.hasEvent, { ...caller, eventId }),
    addEvent: async (eventId) => void (await client.mutation(api.licenses.addEvent, { ...caller, eventId })),
    listRecipes: (ref) => client.query(api.recipes.list, { ...caller, ref }),
    saveRecipe: (ref, { id, name, body }, max) => client.mutation(api.recipes.save, { ...caller, ref, recipe: { id, name, body }, max }),
    deleteRecipes: async (ref, ids) => void (await client.mutation(api.recipes.remove, { ...caller, ref, ids })),
  };
}

export function folderStore(dir: string): Store {
  const path = (key: string) => join(dir, `${encodeURIComponent(key)}.json`);
  async function get<T>(key: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(path(key), "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async function set(key: string, value: unknown) {
    await mkdir(dir, { recursive: true });
    const temporary = `${path(key)}.${crypto.randomUUID()}`;
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, path(key));
  }
  const getPurchase = (ref: string) => get<Entitlement>(`ent/${ref}`);
  const keysOf = async (ref: string) => (await get<string[]>(`keys/${ref}`)) ?? [];
  const listRecipes = async (ref: string) => (await get<StoredRecipe[]>(`recipes/${ref}`)) ?? [];
  return {
    getPurchase,
    async savePurchase(purchase) {
      const next = { ...purchase, keys: (await getPurchase(purchase.ref))?.keys ?? 0 };
      await set(`ent/${purchase.ref}`, next);
      return next;
    },
    async addKey(ref, hash, max) {
      const found = await getPurchase(ref);
      if (!found || found.keys >= max) return false;
      await set(`key/${hash}`, { ref });
      await set(`keys/${ref}`, [...(await keysOf(ref)), hash]);
      await set(`ent/${ref}`, { ...found, keys: found.keys + 1 });
      return true;
    },
    async replaceKey(ref, hash, max, gap) {
      const found = await getPurchase(ref);
      const last = (await get<{ at: number }>(`recovered/${ref}`))?.at ?? 0;
      if (!found || last + gap > Date.now()) return false;
      const all = [...(await keysOf(ref)), hash];
      const kept = all.slice(-max);
      for (const old of all.slice(0, -max)) await rm(path(`key/${old}`), { force: true });
      await set(`key/${hash}`, { ref });
      await set(`keys/${ref}`, kept);
      await set(`ent/${ref}`, { ...found, keys: kept.length });
      await set(`recovered/${ref}`, { at: Date.now() });
      return true;
    },
    async findByKey(hash) {
      const key = await get<{ ref: string }>(`key/${hash}`);
      return key && getPurchase(key.ref);
    },
    hasEvent: async (id) => (await get(`event/${id}`)) !== null,
    addEvent: (id) => set(`event/${id}`, { at: Date.now() }),
    listRecipes,
    async saveRecipe(ref, recipe, max) {
      const recipes = await listRecipes(ref);
      const at = recipes.findIndex((r) => r.id === recipe.id);
      if (at < 0 && recipes.length >= max) return false;
      await set(`recipes/${ref}`, at < 0 ? [...recipes, recipe] : recipes.with(at, recipe));
      return true;
    },
    async deleteRecipes(ref, ids) {
      await set(`recipes/${ref}`, (await listRecipes(ref)).filter((r) => !ids.includes(r.id)));
    },
  };
}
