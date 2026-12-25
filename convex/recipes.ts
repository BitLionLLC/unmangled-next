/**
 * Storage for saved recipes. Like licenses.ts, called only by src/server/store.ts, which
 * has already checked whose recipes these are.
 */
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { authorize, caller } from "./access";
import { recipe } from "./schema";

/** Far above the site's own limit, which `save` enforces. Keeps every read bounded. */
const MOST = 200;

const all = (ctx: QueryCtx, live: boolean, ref: string) =>
  ctx.db
    .query("recipes")
    .withIndex("by_recipe", (q) => q.eq("live", live).eq("ref", ref))
    .take(MOST);

/** Oldest first. */
export const list = query({
  args: { ...caller, ref: v.string() },
  returns: v.array(v.object(recipe)),
  handler: async (ctx, { secret, live, ref }) => {
    authorize(secret);
    const found = await all(ctx, live, ref);
    return found.sort((a, b) => a._creationTime - b._creationTime).map(({ id, name, body }) => ({ id, name, body }));
  },
});

/** Returns false when the subscription already has `max` recipes. */
export const save = mutation({
  args: { ...caller, ref: v.string(), recipe: v.object(recipe), max: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { secret, live, ref, recipe, max }) => {
    authorize(secret);
    const found = await all(ctx, live, ref);
    const old = found.find((r) => r.id === recipe.id);
    if (old) await ctx.db.patch("recipes", old._id, recipe);
    else if (found.length >= max) return false;
    else await ctx.db.insert("recipes", { ...recipe, live, ref });
    return true;
  },
});

export const remove = mutation({
  args: { ...caller, ref: v.string(), ids: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { secret, live, ref, ids }) => {
    authorize(secret);
    for (const { _id, id } of await all(ctx, live, ref)) if (ids.includes(id)) await ctx.db.delete("recipes", _id);
    return null;
  },
});
