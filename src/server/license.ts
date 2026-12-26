import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { type Entitlement, isAllowed, type Plan } from "./entitlements";
import type { Store } from "./store";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // No I, L, O, or U, which are easy to misread.
const DAY = 24 * 3_600_000;
/** Pro tokens are renewed quietly while online. This is how long one works without a connection. */
const PRO_TOKEN_LIFE = 3 * DAY;
/** An expired token can still ask for a new one for this long. */
const REFRESH_WINDOW = 90 * DAY;
const MAX_KEYS = 5;
/** How long an emailed link to the subscription page works. */
export const MANAGE_HOURS = 24;
/** A purchase gets at most one recovery email in this time. */
export const RECOVERY_GAP = 10 * 60_000;

export interface TokenBody {
  plan: Plan;
  ref: string;
  /** Issued and expiry times, in milliseconds. */
  iat: number;
  exp: number;
}

/** 25 random characters, 125 bits: far beyond guessing. */
export function newKey(): string {
  const characters = Array.from(randomBytes(25), (byte) => ALPHABET[byte % 32]).join("");
  return characters.match(/.{5}/g)!.join("-");
}

export function normalizeKey(input: string): string | null {
  const key = input.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return key.length === 25 && [...key].every((c) => ALPHABET.includes(c)) ? key : null;
}

const hashOf = (key: string) => createHash("sha256").update(normalizeKey(key) ?? "").digest("hex");
const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("base64url");

function matches(given: string, expected: string) {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

export function issueToken(entitlement: Entitlement, secret: string, now = Date.now()) {
  const exp = entitlement.plan === "pass" ? entitlement.until : Math.min(entitlement.until, now + PRO_TOKEN_LIFE);
  const payload: TokenBody = { plan: entitlement.plan, ref: entitlement.ref, iat: now, exp };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${sign(body, secret)}`, plan: entitlement.plan, expiresAt: exp };
}

export function readToken(token: string, secret: string, now = Date.now()): TokenBody | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  if (!matches(signature, sign(body, secret))) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as TokenBody;
  return payload.exp + REFRESH_WINDOW > now ? payload : null;
}

/**
 * Makes a key for a purchase. Only its hash is stored, so it can't be shown again; opening
 * the same receipt page elsewhere makes another key, up to a small limit.
 */
export async function issueKey(store: Store, entitlement: Entitlement): Promise<string | null> {
  const key = newKey();
  return (await store.addKey(entitlement.ref, hashOf(key), MAX_KEYS)) ? key : null;
}

/** Makes a key for a buyer who lost theirs. Null if one was made moments ago. */
export async function reissueKey(store: Store, ref: string): Promise<string | null> {
  const key = newKey();
  return (await store.replaceKey(ref, hashOf(key), MAX_KEYS, RECOVERY_GAP)) ? key : null;
}

/**
 * A pass to Stripe's subscription page, for an emailed link. It's signed differently from a
 * license, so neither can stand in for the other, and it unlocks no downloads.
 */
export function issueManageToken(ref: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ref, exp: now + MANAGE_HOURS * 3_600_000 })).toString("base64url");
  return `manage.${body}.${sign(`manage.${body}`, secret)}`;
}

/** The subscription a link is for, or null when it's forged or too old. */
export function readManageToken(token: string, secret: string, now = Date.now()): string | null {
  const [kind, body, signature, extra] = token.split(".");
  if (kind !== "manage" || !body || !signature || extra !== undefined) return null;
  if (!matches(signature, sign(`manage.${body}`, secret))) return null;
  const { ref, exp } = JSON.parse(Buffer.from(body, "base64url").toString()) as { ref: string; exp: number };
  return exp > now ? ref : null;
}

export async function findByKey(store: Store, input: string): Promise<Entitlement | null> {
  return normalizeKey(input) ? store.findByKey(hashOf(input)) : null;
}

/** Why a purchase doesn't unlock anything right now, or null if it does. */
export function refusal(entitlement: Entitlement | null): string | null {
  if (!entitlement) return "We don’t recognize that license key. Check it for typing mistakes.";
  if (isAllowed(entitlement)) return null;
  switch (entitlement.status) {
    case "pending":
      return "Your payment is still being processed. Try again in a few minutes.";
    case "refunded":
      return "This purchase was refunded, so it no longer unlocks downloads.";
    case "past_due":
      return "The last Pro payment didn’t go through. Update your card under “Manage subscription” to continue.";
    default:
      return entitlement.plan === "pass" ? "This pass has ended." : "This Pro subscription has ended.";
  }
}
