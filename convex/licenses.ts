/**
 * Storage for licenses. Called only by the site's payments function (src/server/store.ts),
 * never by a browser. Convex functions have public addresses, so each one checks a secret
 * that only that function knows.
 */
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { authorize, caller } from "./access";
import { purchase } from "./schema";

const stored = v.object({ ...purchase, keys: v.number() });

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

/**
 * Adds a key for someone who lost theirs. When the purchase already has `max`, the oldest stops
 * working. Returns false if this was done less than `gap` milliseconds ago, so that nobody can
 * fill a buyer's mailbox.
 */
export const replaceKey = mutation({
  args: { ...caller, ref: v.string(), hash: v.string(), max: v.number(), gap: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { secret, live, ref, hash, max, gap }) => {
    authorize(secret);
    const found = await find(ctx, live, ref);
    const now = Date.now();
    if (!found || (found.recoveredAt ?? 0) + gap > now) return false;
    const old = await ctx.db
      .query("licenseKeys")
      .withIndex("by_ref", (q) => q.eq("live", live).eq("ref", ref))
      .take(100);
    const extra = old.slice(0, Math.max(0, old.length - max + 1));
    for (const { _id } of extra) await ctx.db.delete("licenseKeys", _id);
    await ctx.db.insert("licenseKeys", { live, hash, ref });
    await ctx.db.patch("purchases", found._id, { keys: old.length - extra.length + 1, recoveredAt: now });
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
