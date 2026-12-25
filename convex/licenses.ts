/**
 * Storage for licenses. Called only by the site's payments function (src/server/store.ts),
 * never by a browser. Convex functions have public addresses, so each one checks a secret
 * that only that function knows.
 */
import { v } from "convex/values";
import { env, mutation, query, type QueryCtx } from "./_generated/server";
import { purchase } from "./schema";

const caller = { secret: v.string(), live: v.boolean() };
const stored = v.object({ ...purchase, keys: v.number() });

function authorize(secret: string) {
  const expected = env.CONVEX_SERVER_SECRET;
  if (!expected || expected.length < 32) throw new Error("CONVEX_SERVER_SECRET is not set on this Convex deployment");
  let different = expected.length ^ secret.length;
  for (let i = 0; i < expected.length; i++) different |= expected.charCodeAt(i) ^ secret.charCodeAt(i);
  if (different) throw new Error("Not allowed");
}

const find = (ctx: QueryCtx, live: boolean, ref: string) =>
  ctx.db
    .query("purchases")
    .withIndex("by_ref", (q) => q.eq("live", live).eq("ref", ref))
    .unique();

async function read(ctx: QueryCtx, live: boolean, ref: string) {
  const found = await find(ctx, live, ref);
  if (!found) return null;
  const { plan, customer, status, until, keys } = found;
  return { plan, ref, customer, status, until, keys };
}

export const getPurchase = query({
  args: { ...caller, ref: v.string() },
  returns: v.union(stored, v.null()),
  handler: async (ctx, { secret, live, ref }) => {
    authorize(secret);
    return read(ctx, live, ref);
  },
});

/** Stores Stripe's current answer for a purchase, keeping its count of license keys. */
export const savePurchase = mutation({
  args: { ...caller, purchase: v.object(purchase) },
  returns: stored,
  handler: async (ctx, { secret, live, purchase }) => {
    authorize(secret);
    const old = await find(ctx, live, purchase.ref);
    if (old) await ctx.db.patch("purchases", old._id, purchase);
    else await ctx.db.insert("purchases", { ...purchase, live, keys: 0 });
    return { ...purchase, keys: old?.keys ?? 0 };
  },
});

/** Returns false when the purchase already has as many keys as allowed. */
export const addKey = mutation({
  args: { ...caller, ref: v.string(), hash: v.string(), max: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { secret, live, ref, hash, max }) => {
    authorize(secret);
    const found = await find(ctx, live, ref);
    if (!found || found.keys >= max) return false;
    await ctx.db.insert("licenseKeys", { live, hash, ref });
    await ctx.db.patch("purchases", found._id, { keys: found.keys + 1 });
    return true;
  },
});

export const findByKey = query({
  args: { ...caller, hash: v.string() },
  returns: v.union(stored, v.null()),
  handler: async (ctx, { secret, live, hash }) => {
    authorize(secret);
    const key = await ctx.db
      .query("licenseKeys")
      .withIndex("by_hash", (q) => q.eq("live", live).eq("hash", hash))
      .unique();
    return key && read(ctx, live, key.ref);
  },
});

const findEvent = (ctx: QueryCtx, live: boolean, eventId: string) =>
  ctx.db
    .query("events")
    .withIndex("by_event", (q) => q.eq("live", live).eq("eventId", eventId))
    .unique();

export const hasEvent = query({
  args: { ...caller, eventId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { secret, live, eventId }) => {
    authorize(secret);
    return (await findEvent(ctx, live, eventId)) !== null;
  },
});

export const addEvent = mutation({
  args: { ...caller, eventId: v.string() },
  returns: v.null(),
  handler: async (ctx, { secret, live, eventId }) => {
    authorize(secret);
    if (!(await findEvent(ctx, live, eventId))) await ctx.db.insert("events", { live, eventId });
    return null;
  },
});
