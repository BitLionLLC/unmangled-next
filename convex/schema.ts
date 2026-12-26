import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** What one purchase allows. Holds no name, email, card details, or anything about a file. */
export const purchase = {
  plan: v.union(v.literal("pass"), v.literal("pro")),
  /** Checkout session ID for a pass, subscription ID for Pro. */
  ref: v.string(),
  customer: v.union(v.string(), v.null()),
  status: v.union(v.literal("active"), v.literal("past_due"), v.literal("pending"), v.literal("ended"), v.literal("refunded")),
  /** Access ends at this time, in milliseconds. */
  until: v.number(),
};

/** Settings and column names a Pro subscriber chose to save. Never rows or file names. */
export const recipe = {
  /** Made by the browser, so sending a recipe twice stores it once. */
  id: v.string(),
  name: v.string(),
  /** The steps and the version of their format, as JSON. Only the browser reads it. */
  body: v.string(),
};

/** `live` keeps real purchases apart from Stripe test-mode ones, so a test key never unlocks the live site. */
export default defineSchema({
  purchases: defineTable({
    ...purchase,
    live: v.boolean(),
    keys: v.number(),
    /** When a new key was last emailed to the buyer, in milliseconds. */
    recoveredAt: v.optional(v.number()),
  }).index("by_ref", ["live", "ref"]),
  /** Only a hash of each license key is stored. */
  licenseKeys: defineTable({ live: v.boolean(), hash: v.string(), ref: v.string() })
    .index("by_hash", ["live", "hash"])
    .index("by_ref", ["live", "ref"]),
  /** `ref` is the Pro subscription the recipe belongs to. */
  recipes: defineTable({ ...recipe, live: v.boolean(), ref: v.string() }).index("by_recipe", ["live", "ref", "id"]),
  /** Stripe webhooks already handled. */
  events: defineTable({ live: v.boolean(), eventId: v.string() }).index("by_event", ["live", "eventId"]),
});
