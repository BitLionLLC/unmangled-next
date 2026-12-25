import { limits } from "@/config/site";
import { type ToolId, tools } from "@/config/tools";
import type { Step } from "./recipes/steps";
import type { AnalyzeOptions } from "./worker/protocol";

/**
 * Keeps one piece of work in this browser while the visitor is at checkout. A small note in
 * localStorage says that something is saved, so the database is never opened needlessly.
 */
export interface SavedWork {
  tool: ToolId;
  files: File[];
  read: AnalyzeOptions;
  options: unknown;
  /** More files that get the same settings. */
  extra?: File[];
  /** Steps that made the open file, when it came from another tool. */
  before?: Step[];
}

const NOTE = "saved-work";
const LIFETIME = 24 * 3_600_000;
export const CLEAR_EVENT = "clear-my-data";

export class TooLargeToSave extends Error {}

function note(): { tool: ToolId; at: number } | null {
  try {
    const value = JSON.parse(localStorage.getItem(NOTE) ?? "null");
    return value && Object.hasOwn(tools, value.tool) && typeof value.at === "number" ? value : null;
  } catch {
    return null;
  }
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("work", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("work");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      // Let "Clear my data" in another tab delete the database.
      db.onversionchange = () => db.close();
      const transaction = db.transaction("work", mode);
      const request = run(transaction.objectStore("work"));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

export const workSize = (work: SavedWork) => [...work.files, ...(work.extra ?? [])].reduce((sum, file) => sum + file.size, 0);

/** Throws TooLargeToSave when the browser can't hold the file. */
export async function saveWork(work: SavedWork): Promise<void> {
  const size = workSize(work);
  if (size > limits.savedWorkBytes) throw new TooLargeToSave();
  const space = await navigator.storage?.estimate?.().catch(() => null);
  if (space?.quota && space.quota - (space.usage ?? 0) < size * 1.2) throw new TooLargeToSave();
  try {
    // The note goes first: if the tab dies between the two, cleanup still knows to look.
    localStorage.setItem(NOTE, JSON.stringify({ tool: work.tool, at: Date.now() }));
    await withStore("readwrite", (store) => store.put(work, "current"));
  } catch {
    await clearWork();
    throw new TooLargeToSave();
  }
}

/** The tool with work waiting, if any. */
export const savedTool = (): ToolId | null => {
  const saved = note();
  return saved && Date.now() - saved.at < LIFETIME ? saved.tool : null;
};

export async function loadWork(tool: ToolId): Promise<SavedWork | null> {
  if (savedTool() !== tool) return null;
  try {
    const work = await withStore<SavedWork | undefined>("readonly", (store) => store.get("current"));
    return work?.files?.length ? work : null;
  } catch {
    return null;
  }
}

export async function clearWork(): Promise<void> {
  if (localStorage.getItem(NOTE) === null) return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase("work");
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
  localStorage.removeItem(NOTE);
}

export async function removeExpiredWork(): Promise<void> {
  if (localStorage.getItem(NOTE) !== null && savedTool() === null) await clearWork();
}
