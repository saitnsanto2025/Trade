import { v } from "convex/values";
import { query } from "./_generated/server";
import { approvedProfile } from "./lib/access";
import { MARKETS } from "./markets";
import { tracked } from "../lib/cycle/assets";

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

// Markets that only publish daily candles never have intraday bars, so short
// timeframes fall back to a readable number of daily bars.
const MIN_DAILY_WINDOW = 90 * DAY;

export const range = query({
  args: { instrumentKey: v.string(), timeframe: v.string() },
  handler: async (ctx, { instrumentKey, timeframe }) => {
    if (!(await approvedProfile(ctx))) return null;
    const plan = PLAN[timeframe] ?? PLAN["1m"];
    const inst = await ctx.db
      .query("instruments")
      .withIndex("by_key", (q) => q.eq("key", instrumentKey))
      .unique();
    if (!inst) return { instrument: null, interval: plan.interval, fallback: false, candles: [] };

    const intraday = inst.market === "deriv";
    let interval = plan.interval;
    let window = plan.window;
    let fallback = false;
    if (!intraday && interval !== "1d") {
      interval = "1d";
      window = Math.max(window, MIN_DAILY_WINDOW);
      fallback = true;
    }

    const anchor = inst.lastTime ?? Date.now();
    const load = async (iv: "5m" | "1h" | "1d", from: number) =>
      await ctx.db
        .query("candles")
        .withIndex("by_inst_interval_t", (q) =>
          q.eq("instrumentKey", instrumentKey).eq("interval", iv).gte("t", from),
        )
        .take(9000);

    let rows = await load(interval, anchor - window);
    if (rows.length < 2 && interval !== "1d") {
      interval = "1d";
      window = Math.max(window, MIN_DAILY_WINDOW);
      fallback = true;
      rows = await load("1d", anchor - window);
    }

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
      fallback,
      candles: rows.map((r) => ({ t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v ?? 0 })),
    };
  },
});

export const instruments = query({
  args: { market: v.string() },
  handler: async (ctx, { market }) => {
    if (!(await approvedProfile(ctx))) return null;
    const markets = market === "all" ? MARKETS : MARKETS.filter((m) => m === market);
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
