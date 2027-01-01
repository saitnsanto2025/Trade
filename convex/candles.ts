import { v } from "convex/values";
import { action, internalQuery, query } from "./_generated/server";
import { approvedProfile } from "./lib/access";
import { marketsFor } from "./markets";
import { internal } from "./_generated/api";
import { COINS, tracked } from "../lib/cycle/assets";
import { LIVE, liveCandles, type Bar } from "../lib/cycle/live";

const HOUR = 3_600_000;
const DAY = 86_400_000;

// Chart window and candle size for each timeframe button.
const PLAN: Record<string, { interval: "5m" | "1h" | "1d"; window: number }> = {
  "4h": { interval: "5m", window: 4 * HOUR },
  "1d": { interval: "5m", window: DAY },
  "1w": { interval: "1h", window: 7 * DAY },
  "1m": { interval: "1h", window: 31 * DAY },
  "1y": { interval: "1d", window: 366 * DAY },
};

// Markets with daily candles only can't show hours, so the shortest view is a week.
const SHORTEST = 7 * DAY;
// Extra bars before the window, so averages and RSI are right from its first bar.
const WARMUP = 90 * DAY;

function lead(rows: { t: number }[], from: number) {
  const i = rows.findIndex((r) => r.t >= from);
  // Thinly traded shares can have almost no days in a week: keep at least five on screen.
  return Math.max(0, Math.min(i < 0 ? rows.length : i, rows.length - 5));
}

export const range = query({
  args: { instrumentKey: v.string(), timeframe: v.string() },
  handler: async (ctx, { instrumentKey, timeframe }) => {
    if (!(await approvedProfile(ctx))) return null;
    const plan = PLAN[timeframe] ?? PLAN["1m"];
    const inst = await ctx.db
      .query("instruments")
      .withIndex("by_key", (q) => q.eq("key", instrumentKey))
      .unique();
    if (!inst) return { instrument: null, interval: plan.interval, fallback: false, lead: 0, candles: [] };

    const anchor = inst.lastTime ?? Date.now();
    const load = async (iv: "5m" | "1h" | "1d", from: number) =>
      await ctx.db
        .query("candles")
        .withIndex("by_inst_interval_t", (q) =>
          q.eq("instrumentKey", instrumentKey).eq("interval", iv).gte("t", from),
        )
        .take(9000);

    let interval = plan.interval;
    let from = anchor - plan.window;
    let rows = inst.market === "deriv" && interval !== "1d" ? await load(interval, from) : [];
    if (rows.length < 2) {
      interval = "1d";
      from = anchor - Math.max(plan.window, SHORTEST);
      rows = await load("1d", from - WARMUP);
    }
    const fallback = interval === "1d" && plan.window < SHORTEST;

    return {
      instrument: {
        key: inst.key,
        market: inst.market,
        symbol: inst.symbol,
        name: inst.name,
        currency: inst.currency,
        lastPrice: inst.lastPrice ?? null,
        lastTime: inst.lastTime ?? null,
        prevClose: inst.prevClose ?? null,
      },
      interval,
      fallback, // the button asks for hours, but only daily prices exist
      lead: lead(rows, from), // how many candles come before the chosen window
      candles: rows.map((r) => ({ t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v ?? 0 })),
    };
  },
});

export const instruments = query({
  args: { market: v.string() },
  handler: async (ctx, { market }) => {
    if (!(await approvedProfile(ctx))) return null;
    const markets = marketsFor(market);
    const out = [];
    for (const m of markets) {
      const rows = await ctx.db
        .query("instruments")
        .withIndex("by_market", (q) => q.eq("market", m))
        .collect();
      out.push(
        ...rows.filter((i) => tracked(i.market, i.symbol)).map((i) => ({
          key: i.key,
          market: i.market,
          symbol: i.symbol,
          name: i.name,
          currency: i.currency,
          lastPrice: i.lastPrice ?? null,
          prevClose: i.prevClose ?? null,
          lastTime: i.lastTime ?? null,
        })),
      );
    }
    return out.sort((a, b) => a.market.localeCompare(b.market) || a.symbol.localeCompare(b.symbol));
  },
});

export const allowed = internalQuery({
  args: {},
  handler: async (ctx) => !!(await approvedProfile(ctx)),
});

/** Today's coin prices straight from the exchange, for the timeframes that daily candles can't show. */
export const live = action({
  args: { instrumentKey: v.string(), timeframe: v.string() },
  handler: async (ctx, { instrumentKey, timeframe }): Promise<{ candles: Bar[]; lead: number; source: string } | null> => {
    if (!(await ctx.runQuery(internal.candles.allowed, {}))) return null;
    const coin = COINS.find((c) => `crypto:${c.symbol}` === instrumentKey);
    if (!coin || !LIVE[timeframe]) return null;
    try {
      return await liveCandles(coin, timeframe, Date.now());
    } catch (e) {
      console.warn("Live candles:", e instanceof Error ? e.message : e);
      return null; // the chart keeps showing daily prices
    }
  },
});
