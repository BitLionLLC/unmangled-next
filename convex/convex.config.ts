import { defineApp } from "convex/server";
import { v } from "convex/values";

export default defineApp({
  env: {
    /** At least 32 random characters. The site's payments function must have the same value. */
    CONVEX_SERVER_SECRET: v.string(),
  },
});
