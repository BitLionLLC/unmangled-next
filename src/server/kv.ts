import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getStore } from "@netlify/blobs";
import { isTestMode } from "./env";

export interface Kv {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

/**
 * Netlify Blobs in production. Stores are shared by every deploy of a site, so test and
 * live data get separate ones. Set KV_DIR to use a local folder instead.
 */
export function kv(): Kv {
  if (process.env.KV_DIR) return folderKv(process.env.KV_DIR);
  const store = getStore({ name: isTestMode() ? "licenses-test" : "licenses-live", consistency: "strong" });
  return {
    get: async <T>(key: string) => (await store.get(key, { type: "json" })) as T | null,
    set: async (key, value) => void (await store.setJSON(key, value)),
  };
}

function folderKv(dir: string): Kv {
  const path = (key: string) => join(dir, `${encodeURIComponent(key)}.json`);
  return {
    async get<T>(key: string) {
      try {
        return JSON.parse(await readFile(path(key), "utf8")) as T;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async set(key, value) {
      await mkdir(dir, { recursive: true });
      const temporary = `${path(key)}.${crypto.randomUUID()}`;
      await writeFile(temporary, JSON.stringify(value));
      await rename(temporary, path(key));
    },
  };
}
