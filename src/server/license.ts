import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { type Entitlement, isAllowed, type Plan } from "./entitlements";
import type { Kv } from "./kv";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // No I, L, O, or U, which are easy to misread.
const DAY = 24 * 3_600_000;
/** Pro tokens are renewed quietly while online. This is how long one works without a connection. */
const PRO_TOKEN_LIFE = 3 * DAY;
/** An expired token can still ask for a new one for this long. */
const REFRESH_WINDOW = 90 * DAY;
const MAX_KEYS = 5;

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

export function issueToken(entitlement: Entitlement, secret: string, now = Date.now()) {
  const exp = entitlement.plan === "pass" ? entitlement.until : Math.min(entitlement.until, now + PRO_TOKEN_LIFE);
  const payload: TokenBody = { plan: entitlement.plan, ref: entitlement.ref, iat: now, exp };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${sign(body, secret)}`, plan: entitlement.plan, expiresAt: exp };
}

export function readToken(token: string, secret: string, now = Date.now()): TokenBody | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as TokenBody;
  return payload.exp + REFRESH_WINDOW > now ? payload : null;
}

/**
 * Makes a key for a purchase. Only its hash is stored, so it can't be shown again; opening
 * the same receipt page elsewhere makes another key, up to a small limit.
 */
export async function issueKey(kv: Kv, entitlement: Entitlement): Promise<string | null> {
  if (entitlement.keys >= MAX_KEYS) return null;
  const key = newKey();
  await kv.set(`key/${hashOf(key)}`, { ref: entitlement.ref });
  await kv.set(`ent/${entitlement.ref}`, { ...entitlement, keys: entitlement.keys + 1 });
  return key;
}

export async function findByKey(kv: Kv, input: string): Promise<Entitlement | null> {
  if (!normalizeKey(input)) return null;
  const record = await kv.get<{ ref: string }>(`key/${hashOf(input)}`);
  return record && kv.get<Entitlement>(`ent/${record.ref}`);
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
