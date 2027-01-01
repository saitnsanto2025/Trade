import { v } from "convex/values";
import { BACKUP_URL, NAMES_URL, RATES_URL, addNames, historyUrl, mergeRates, nameOf, parseBackup, parseHistory, parseRates, type Point, type Rate } from "../lib/fx";
import { internal } from "./_generated/api";
import { action, internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import { requireSuperadmin } from "./lib/access";

/**
 * Exchange rates for the super admin's Currency tab. Checked every 15 minutes
 * (crons.ts); an open page changes by itself when a new rate is stored. No key needed.
 */
const MINUTE = 60_000;
const rateArg = v.object({ code: v.string(), rate: v.number(), date: v.string(), name: v.union(v.string(), v.null()), symbol: v.union(v.string(), v.null()), type: v.string() });

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return await res.json();
}

/** Every currency with its rate for one US dollar. Null until the first check has worked. */
export const rates = query({
  args: {},
  handler: async (ctx) => {
    await requireSuperadmin(ctx);
    const row = await ctx.db.query("fxRates").first();
    if (!row) return null;
    return {
      checkedAt: row.checkedAt, changedAt: row.changedAt, backup: row.backup,
      list: row.rates.filter((r) => r.type === "currency").map((r) => ({ code: r.code, rate: r.rate, date: r.date, symbol: r.symbol, name: nameOf(r.code, r.name) })),
    };
  },
});

export const allowed = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireSuperadmin(ctx);
    return null;
  },
});

export const stored = internalQuery({ args: {}, handler: async (ctx) => await ctx.db.query("fxRates").first() });

export const save = internalMutation({
  args: { rates: v.array(rateArg), backup: v.boolean() },
  handler: async (ctx, { rates: fresh, backup }) => {
    const now = Date.now();
    const row = await ctx.db.query("fxRates").first();
    const merged = mergeRates(row?.rates ?? [], fresh, now);
    if (!row) return void (await ctx.db.insert("fxRates", { rates: merged, backup, checkedAt: now, changedAt: now }));
    const was = new Map(row.rates.map((r) => [r.code, r.rate]));
    const changed = merged.some((r) => was.get(r.code) !== r.rate);
    await ctx.db.patch(row._id, { rates: merged, backup, checkedAt: now, ...(changed ? { changedAt: now } : {}) });
  },
});

export const refresh = internalAction({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const row: { rates: Rate[]; checkedAt: number; backup: boolean } | null = await ctx.runQuery(internal.fx.stored, {});
    if (row && Date.now() - row.checkedAt < MINUTE) return true;
    try {
      let fresh = parseRates(await getJson(RATES_URL));
      if (!fresh) throw new Error("the reply wasn't complete");
      const named = new Set(row?.rates.filter((r) => r.name).map((r) => r.code));
      if (fresh.some((r) => !named.has(r.code))) {
        // Names only matter for looks, so the rates are kept without them.
        fresh = addNames(fresh, await getJson(NAMES_URL).catch(() => null));
      }
      await ctx.runMutation(internal.fx.save, { rates: fresh, backup: false });
      return true;
    } catch (e) {
      console.warn("fx: main source failed:", e instanceof Error ? e.message : e);
    }
    // The backup changes once a day and asks not to be called more than hourly.
    if (row && Date.now() - row.checkedAt < 60 * MINUTE) return false;
    try {
      const fresh = parseBackup(await getJson(BACKUP_URL));
      if (!fresh) throw new Error("the reply wasn't complete");
      await ctx.runMutation(internal.fx.save, { rates: fresh, backup: true });
      return true;
    } catch (e) {
      console.error("fx: backup failed too:", e instanceof Error ? e.message : e);
      return false;
    }
  },
});

/** "Check now" on the page. */
export const checkNow = action({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    await ctx.runQuery(internal.fx.allowed, {});
    return await ctx.runAction(internal.fx.refresh, {});
  },
});

/** Shillings for one unit of a currency over time, for the chart. */
export const history = action({
  args: { code: v.string(), range: v.union(v.literal("1m"), v.literal("3m"), v.literal("1y")), weak: v.boolean() },
  handler: async (ctx, { code, range, weak }): Promise<Point[] | null> => {
    await ctx.runQuery(internal.fx.allowed, {});
    if (!/^[A-Z]{3}$/.test(code)) return null;
    try {
      return parseHistory(await getJson(historyUrl(code, range, weak, Date.now())), weak);
    } catch (e) {
      console.warn("fx: history failed:", e instanceof Error ? e.message : e);
      return null;
    }
  },
});
