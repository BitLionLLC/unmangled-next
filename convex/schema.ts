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

/** `live` keeps real purchases apart from Stripe test-mode ones, so a test key never unlocks the live site. */
export default defineSchema({
  purchases: defineTable({ ...purchase, live: v.boolean(), keys: v.number() }).index("by_ref", ["live", "ref"]),
  /** Only a hash of each license key is stored. */
  licenseKeys: defineTable({ live: v.boolean(), hash: v.string(), ref: v.string() }).index("by_hash", ["live", "hash"]),
  /** Stripe webhooks already handled. */
  events: defineTable({ live: v.boolean(), eventId: v.string() }).index("by_event", ["live", "eventId"]),
});
