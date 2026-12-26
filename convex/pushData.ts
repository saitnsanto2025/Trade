import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { approvedProfile } from "./lib/access";

export const forUsers = internalQuery({
  args: { userIds: v.array(v.id("users")) },
  handler: async (ctx, { userIds }) => {
    const out = [];
    for (const userId of userIds) {
      const rows = await ctx.db
        .query("pushSubscriptions")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
      out.push(...rows.map((r) => ({ userId: r.userId, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth })));
    }
    return out;
  },
});

/** One of the caller's own devices. */
export const mine = internalQuery({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const p = await approvedProfile(ctx);
    const r = p && (await ctx.db.query("pushSubscriptions").withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint)).unique());
    return r && r.userId === p.userId ? { endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth } : null;
  },
});

export const remove = internalMutation({
  args: { endpoints: v.array(v.string()) },
  handler: async (ctx, { endpoints }) => {
    for (const endpoint of endpoints) {
      const row = await ctx.db
        .query("pushSubscriptions")
        .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
        .unique();
      if (row) await ctx.db.delete(row._id);
    }
  },
});
