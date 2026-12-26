import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { approvedProfile } from "./lib/access";
import { MARKETS } from "./markets";
import { tracked } from "../lib/cycle/assets";
import { STRATEGY } from "../lib/cycle/signal";
import { FAILED_NOTE, scoreFailed } from "../lib/scores";

function shape(s: Doc<"signals">, inst: Doc<"instruments"> | null, ready: Doc<"readiness"> | null, turnover: number | null = null) {
  const failed = scoreFailed(s.market, s.strategy);
  return {
    id: s._id,
    market: s.market,
    symbol: s.symbol,
    name: inst?.name ?? s.symbol,
    instrumentKey: s.instrumentKey,
    side: s.side,
    action: s.action,
    strategy: s.strategy,
    entry: s.entry,
    stop: s.stop ?? null,
    target1: s.target1 ?? null,
    target2: s.target2 ?? null,
    scoreFailed: failed,
    confidence: failed ? 0 : s.confidence,
    confidenceNote: failed ? FAILED_NOTE : (s.confidenceNote ?? null),
    horizon: s.horizon,
    holdLabel: s.holdLabel,
    validFrom: s.validFrom,
    validUntil: s.validUntil,
    currency: s.currency,
    // The nightly job writes the raw score into its reasons too.
    analytics: failed
      ? { ...s.analytics, score: undefined, reasons: s.analytics.reasons?.map((r) => r.replace(/score [\d.]+ above the model's typical [\d.]+/, "scored above the model's usual level").replace(/^bullish prob [\d.]+%/, "passed the model's buy level")) }
      : s.analytics,
    status: s.status,
    outcomeR: s.outcomeR ?? null,
    closedAt: s.closedAt ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    turnover, // stocks: value traded on a typical day
    lastPrice: inst?.lastPrice ?? null,
    lastTime: inst?.lastTime ?? null,
    // A market's validation belongs to its bot's model. The DCA cycle never inherits it.
    validated: s.strategy !== STRATEGY && ready?.decision === "pass",
    readinessPercent: s.strategy === STRATEGY ? 0 : (ready?.percent ?? 0),
  };
}

export type SignalView = ReturnType<typeof shape>;

/** Live signals for the board, newest first. */
export const board = query({
  args: { market: v.string(), horizon: v.string() },
  handler: async (ctx, { market, horizon }) => {
    if (!(await approvedProfile(ctx))) return null;
    const now = Date.now();
    const markets = market === "all" ? MARKETS : MARKETS.filter((m) => m === market);
    const readiness = await ctx.db.query("readiness").collect();
    const out: SignalView[] = [];
    for (const m of markets) {
      const rows = await ctx.db
        .query("signals")
        .withIndex("by_status_market", (q) => q.eq("status", "active").eq("market", m))
        .collect();
      for (const s of rows) {
        if (s.validUntil <= now || !tracked(s.market, s.symbol)) continue;
        if (horizon !== "all" && s.horizon !== horizon) continue;
        const inst = await ctx.db
          .query("instruments")
          .withIndex("by_key", (q) => q.eq("key", s.instrumentKey))
          .unique();
        const stock = (m === "us" || m === "nse") && s.strategy !== STRATEGY
          ? await ctx.db.query("cycle").withIndex("by_key", (q) => q.eq("key", s.instrumentKey)).unique()
          : null;
        out.push(shape(s, inst, readiness.find((r) => r.market === m) ?? null, stock?.turnover ?? null));
      }
    }
    // DCA cycle signals lead, then anything that asks for a trade.
    const weight = (s: SignalView) =>
      (s.strategy === STRATEGY ? 0 : 2) + (s.action === "BUY" || s.action === "SELL" ? 0 : s.action === "WAIT" ? 6 : 1);
    out.sort((a, b) => weight(a) - weight(b) || b.confidence - a.confidence || b.createdAt - a.createdAt);
    return out.slice(0, 300);
  },
});

/** Recent signals for one instrument, including resolved ones. */
export const forInstrument = query({
  args: { instrumentKey: v.string() },
  handler: async (ctx, { instrumentKey }) => {
    if (!(await approvedProfile(ctx))) return null;
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_instrument", (q) => q.eq("instrumentKey", instrumentKey))
      .order("desc")
      .take(60);
    const inst = await ctx.db
      .query("instruments")
      .withIndex("by_key", (q) => q.eq("key", instrumentKey))
      .unique();
    const ready = inst
      ? await ctx.db
          .query("readiness")
          .withIndex("by_market", (q) => q.eq("market", inst.market))
          .unique()
      : null;
    return rows.map((s) => shape(s, inst, ready));
  },
});
