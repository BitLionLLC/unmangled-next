import { v } from "convex/values";
import { env } from "./_generated/server";

/** Convex functions have public addresses, so each one takes a secret that only the site's server knows. */
export const caller = { secret: v.string(), live: v.boolean() };

export function authorize(secret: string) {
  const expected = env.CONVEX_SERVER_SECRET;
  if (!expected || expected.length < 32) throw new Error("CONVEX_SERVER_SECRET is not set on this Convex deployment");
  let different = expected.length ^ secret.length;
  for (let i = 0; i < expected.length; i++) different |= expected.charCodeAt(i) ^ secret.charCodeAt(i);
  if (different) throw new Error("Not allowed");
}
