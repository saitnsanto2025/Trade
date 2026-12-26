import { isHidden } from "../lib/markets";
import { scoreFailed } from "../lib/scores";
import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { approvedProfile } from "./lib/access";
import { tracked } from "../lib/cycle/assets";

export const MARKETS = ["deriv", "us", "nse", "crypto"] as const;
type Market = (typeof MARKETS)[number];
/** The markets to read for a screen: one, or every market that isn't hidden. */
export const marketsFor = (market: string) => MARKETS.filter((m) => !isHidden(m) && (market === "all" || m === market));

export const MARKET_INFO: Record<Market, { name: string; venue: string; currency: string; style: string }> = {
  deriv: { name: "Deriv", venue: "MT5, synthetic indices and crypto CFDs", currency: "USD", style: "Intraday scalping, 5-minute candles" },
  us: { name: "US stocks", venue: "NYSE / Nasdaq", currency: "USD", style: "DCA by market cycle, plus 5-session swings" },
  nse: { name: "NSE Kenya", venue: "Nairobi Securities Exchange", currency: "KES", style: "DCA by market cycle, plus 60-session trades" },
  crypto: { name: "Crypto", venue: "BTC, ETH, SOL and AAVE", currency: "USDT", style: "Weekly buying by market cycle (DCA)" },
};

const NOT_STARTED = (m: Market) => ({
  market: m,
  stage: "Waiting for first data",
  percent: 0,
  decision: "not_started" as const,
  etaDate: undefined as number | undefined,
  criteria: "The bot for this market has not reported yet.",
  tracks: [] as Doc<"readiness">["tracks"],
  notes: [] as string[],
  updatedAt: 0,
});

/** Validation progress and live-signal summary for every market. */
export const overview = query({
  args: {},
  handler: async (ctx) => {
    if (!(await approvedProfile(ctx))) return null;
    const now = Date.now();
    const rows = await ctx.db.query("readiness").collect();
    const out = [];
    for (const m of marketsFor("all")) {
      const r = rows.find((x) => x.market === m);
      const active = await ctx.db
        .query("signals")
        .withIndex("by_status_market", (q) => q.eq("status", "active").eq("market", m))
        .collect();
      const live = active.filter((s) => s.validUntil > now && tracked(s.market, s.symbol));
      const buys = live.filter((s) => s.side === "buy" && s.action !== "HOLD" && s.action !== "WAIT");
      const sells = live.filter((s) => s.side === "sell");
      const lastSignal = live.reduce((t, s) => Math.max(t, s.updatedAt), 0);
      const scored = live.filter((s) => !scoreFailed(s.market, s.strategy));
      out.push({
        ...MARKET_INFO[m],
        readiness: r
          ? {
              market: r.market,
              stage: r.stage,
              percent: r.percent,
              decision: r.decision,
              etaDate: r.etaDate,
              criteria: r.criteria,
              tracks: r.tracks,
              notes: r.notes,
              updatedAt: r.updatedAt,
            }
          : NOT_STARTED(m),
        market: m,
        liveSignals: live.length,
        buys: buys.length,
        sells: sells.length,
        avgConfidence: scored.length ? scored.reduce((a, s) => a + s.confidence, 0) / scored.length : null,
        lastUpdate: Math.max(lastSignal, r?.updatedAt ?? 0) || null,
      });
    }
    return out;
  },
});

/**
 * Every resolved signal with a result between two times, for the performance
 * calendar. Bucketing into days happens in the browser, in the viewer's own
 * time zone.
 */
export const calendar = query({
  args: { market: v.string(), from: v.number(), to: v.number() },
  handler: async (ctx, { market, from, to }) => {
    if (!(await approvedProfile(ctx))) return null;
    if (to - from > 400 * 86_400_000) throw new Error("Ask for at most about a year at a time.");
    const markets = marketsFor(market);
    const out: { t: number; r: number; market: Market; symbol: string; side: string }[] = [];
    for (const m of markets) {
      const rows = await ctx.db
        .query("signals")
        .withIndex("by_market_closed", (q) => q.eq("market", m).gte("closedAt", from).lt("closedAt", to))
        .collect();
      for (const r of rows) {
        if (r.outcomeR === undefined || r.closedAt === undefined || !tracked(r.market, r.symbol)) continue;
        out.push({ t: r.closedAt, r: r.outcomeR, market: m, symbol: r.symbol, side: r.side });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  },
});

/** Track record of resolved signals for one market (or all). */
export const performance = query({
  args: { market: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, { market, days }) => {
    if (!(await approvedProfile(ctx))) return null;
    const since = Date.now() - (days ?? 90) * 86_400_000;
    const markets = marketsFor(market);
    const resolved: Doc<"signals">[] = [];
    for (const m of markets) {
      const rows = await ctx.db
        .query("signals")
        .withIndex("by_market_closed", (q) => q.eq("market", m).gte("closedAt", since))
        .collect();
      resolved.push(...rows.filter((r) => r.outcomeR !== undefined && tracked(r.market, r.symbol)));
    }
    const won = resolved.filter((r) => (r.outcomeR ?? 0) > 0).length;
    const totalR = resolved.reduce((a, r) => a + (r.outcomeR ?? 0), 0);
    const byDay = new Map<number, number>();
    for (const r of resolved) {
      const d = Math.floor((r.closedAt ?? 0) / 86_400_000) * 86_400_000;
      byDay.set(d, (byDay.get(d) ?? 0) + (r.outcomeR ?? 0));
    }
    let running = 0;
    const curve = [...byDay.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([t, r]) => ({ t, cumR: (running += r) }));
    return {
      trades: resolved.length,
      won,
      winRate: resolved.length ? won / resolved.length : null,
      avgR: resolved.length ? totalR / resolved.length : null,
      totalR,
      curve,
    };
  },
});
