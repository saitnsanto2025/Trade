import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

const DAY = 86_400_000;

/**
 * Deletes everything left in this Convex project from before the platform
 * (the old Data-collector `stockPrices` table). Run it once from the Convex
 * dashboard: Functions → maintenance:purgeLegacyData → Run. It reschedules
 * itself until the table is empty. This cannot be undone.
 */
export const purgeLegacyData = internalMutation({
  args: { table: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const table = args.table ?? "stockPrices";
    if (table !== "stockPrices") throw new Error("Only legacy tables can be purged here.");
    // The legacy table isn't in this schema, so it's read without types.
    const db = ctx.db as unknown as {
      query: (t: string) => { take: (n: number) => Promise<{ _id: string }[]> };
      delete: (id: string) => Promise<void>;
    };
    const batch = await db.query(table).take(500);
    for (const row of batch) await db.delete(row._id);
    if (batch.length === 500) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeLegacyData, { table });
    }
    return { deleted: batch.length, more: batch.length === 500 };
  },
});

/** Marks signals whose entry window has passed without an outcome as expired. */
export const expireSignals = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let n = 0;
    for (const m of ["deriv", "us", "nse", "crypto"] as const) {
      const active = await ctx.db
        .query("signals")
        .withIndex("by_status_market", (q) => q.eq("status", "active").eq("market", m))
        .collect();
      for (const s of active) {
        if (s.validUntil < now) {
          await ctx.db.patch(s._id, { status: "expired", closedAt: now, updatedAt: now });
          n++;
        }
      }
    }
    return n;
  },
});

/** Keeps storage bounded: 5-minute candles for 45 days, hourly for 2 years. */
export const pruneCandles = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const limits = [
      { interval: "5m" as const, before: now - 45 * DAY },
      { interval: "1h" as const, before: now - 730 * DAY },
    ];
    let removed = 0;
    let more = false;
    for (const inst of await ctx.db.query("instruments").collect()) {
      for (const { interval, before } of limits) {
        const old = await ctx.db
          .query("candles")
          .withIndex("by_inst_interval_t", (q) =>
            q.eq("instrumentKey", inst.key).eq("interval", interval).lt("t", before),
          )
          .take(1000);
        for (const c of old) await ctx.db.delete(c._id);
        removed += old.length;
        if (old.length === 1000) more = true;
      }
    }
    if (more) await ctx.scheduler.runAfter(0, internal.maintenance.pruneCandles, {});
    return removed;
  },
});
