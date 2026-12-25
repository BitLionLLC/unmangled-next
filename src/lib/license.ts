"use client";

import { useSyncExternalStore } from "react";
import { ApiError, call } from "./api";

export interface License {
  token: string;
  plan: "pass" | "pro";
  expiresAt: number;
  /** Kept so the buyer can look it up again on this device. */
  key: string | null;
  checkedAt: number;
  /** Why the server last refused this license, if it did. */
  problem: string | null;
}

export type LicenseView = License & { active: boolean };
type Issued = Pick<License, "token" | "plan" | "expiresAt"> & { key?: string | null };

const NAME = "license";
const HOUR = 3_600_000;
const listeners = new Set<() => void>();
let cache: { raw: string | null; view: LicenseView | null } = { raw: null, view: null };

function snapshot(): LicenseView | null {
  const raw = localStorage.getItem(NAME);
  const active = (license: License) => !license.problem && license.expiresAt > Date.now();
  if (raw !== cache.raw || (cache.view && cache.view.active !== active(cache.view))) {
    let view: LicenseView | null = null;
    try {
      const license = JSON.parse(raw ?? "null") as License | null;
      if (license && typeof license.token === "string") view = { ...license, active: active(license) };
    } catch {
      /* Unreadable, so treat it as missing. */
    }
    cache = { raw, view };
  }
  return cache.view;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // "storage" fires when another tab finishes checkout. The timer notices a pass running out.
  window.addEventListener("storage", listener);
  const timer = setInterval(listener, 30_000);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    clearInterval(timer);
  };
}

export const useLicense = () => useSyncExternalStore(subscribe, snapshot, () => null);

/** The Pro license on this device, and the subscription it belongs to. It may have ended. */
export function proLicense(): { token: string; account: string; active: boolean } | null {
  const license = snapshot();
  if (license?.plan !== "pro") return null;
  try {
    const body = license.token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return { token: license.token, account: (JSON.parse(atob(body)) as { ref: string }).ref, active: license.active };
  } catch {
    return null;
  }
}

function store(license: License | null) {
  if (license) localStorage.setItem(NAME, JSON.stringify(license));
  else localStorage.removeItem(NAME);
  listeners.forEach((listener) => listener());
}

const accept = (issued: Issued, key: string | null) =>
  store({ token: issued.token, plan: issued.plan, expiresAt: issued.expiresAt, key, checkedAt: Date.now(), problem: null });

export async function claim(session: string) {
  const issued = await call<Issued>({ path: "license/claim", body: { session } });
  accept(issued, issued.key ?? null);
}

export async function activate(key: string) {
  accept(await call<Issued>({ path: "license/activate", body: { key } }), key.trim());
}

export const forgetLicense = () => store(null);

/** Quietly renews a license, and notices when one was refunded or ended. */
export async function refreshLicense(force = false) {
  const now = snapshot();
  if (!now) return;
  const age = Date.now() - now.checkedAt;
  if (!force && age < (now.plan === "pass" ? HOUR : 12 * HOUR)) return;
  if (now.plan === "pass" && now.expiresAt < Date.now()) return;
  try {
    accept(await call<Issued>({ path: "license/refresh", body: { token: now.token } }), now.key);
  } catch (error) {
    // Only a clear refusal counts. Being offline must not take away what was paid for.
    if (error instanceof ApiError && error.status === 410) store({ ...now, checkedAt: Date.now(), problem: error.message });
  }
}
