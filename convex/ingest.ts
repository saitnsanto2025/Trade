import { v } from "convex/values";
import { tracked } from "../lib/cycle/assets";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { deliver, outcomeEvent, signalEvents, validationEvent } from "./notifications";
import { analytics, market, side, track } from "./schema";

/*
 * Write side of the platform. The two bots post here through the HTTP
 * endpoint in http.ts, which checks the INGEST_SECRET before calling these.
 * Times in payloads are Unix seconds; they are stored as milliseconds.
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;

export function horizonFor(holdMinutes: number) {
  if (holdMinutes <= 240) return "4h" as const;
  if (holdMinutes <= 1440) return "1d" as const;
  if (holdMinutes <= 10080) return "1w" as const;
  if (holdMinutes <= 44640) return "1m" as const;
  return "1y" as const;
}

const instrumentArg = v.object({
  market,
  symbol: v.string(),
  name: v.optional(v.string()),
  currency: v.string(),
});

async function upsertInstrument(
  ctx: MutationCtx,
  i: { market: "deriv" | "us" | "nse" | "crypto"; symbol: string; name?: string; currency: string },
) {
  const key = `${i.market}:${i.symbol}`;
  const existing = await ctx.db
    .query("instruments")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  if (existing) {
    if ((i.name && i.name !== existing.name) || i.currency !== existing.currency) {
      await ctx.db.patch(existing._id, { name: i.name ?? existing.name, currency: i.currency, updatedAt: Date.now() });
    }
    return existing;
  }
  const id = await ctx.db.insert("instruments", {
    key,
    market: i.market,
    symbol: i.symbol,
    name: i.name ?? i.symbol,
    currency: i.currency,
    updatedAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
}

export const instruments = internalMutation({
  args: { items: v.array(instrumentArg) },
  handler: async (ctx, { items }) => {
    const wanted = items.filter((i) => tracked(i.market, i.symbol));
    for (const i of wanted) await upsertInstrument(ctx, i);
    return wanted.length;
  },
});

const candleArg = v.object({
  t: v.number(),
  o: v.number(),
  h: v.number(),
  l: v.number(),
  c: v.number(),
  v: v.optional(v.number()),
});

async function upsertCandle(
  ctx: MutationCtx,
  key: string,
  interval: "5m" | "1h" | "1d",
  bucket: number,
  src: { t: number; o: number; h: number; l: number; c: number; v?: number },
  rollup: boolean,
) {
  const existing = await ctx.db
    .query("candles")
    .withIndex("by_inst_interval_t", (q) =>
      q.eq("instrumentKey", key).eq("interval", interval).eq("t", bucket),
    )
    .unique();
  if (!existing) {
    await ctx.db.insert("candles", {
      instrumentKey: key,
      interval,
      t: bucket,
      o: src.o,
      h: src.h,
      l: src.l,
      c: src.c,
      v: rollup ? undefined : src.v,
      firstT: rollup ? src.t : undefined,
      lastT: rollup ? src.t : undefined,
    });
    return;
  }
  if (!rollup) {
    await ctx.db.patch(existing._id, { o: src.o, h: src.h, l: src.l, c: src.c, v: src.v });
    return;
  }
  const firstT = existing.firstT ?? existing.t;
  const lastT = existing.lastT ?? existing.t;
  await ctx.db.patch(existing._id, {
    h: Math.max(existing.h, src.h),
    l: Math.min(existing.l, src.l),
    o: src.t < firstT ? src.o : existing.o,
    firstT: Math.min(firstT, src.t),
    c: src.t >= lastT ? src.c : existing.c,
    lastT: Math.max(lastT, src.t),
  });
}

export const candles = internalMutation({
  args: {
    instrument: instrumentArg,
    interval: v.union(v.literal("5m"), v.literal("1d")),
    candles: v.array(candleArg),
  },
  handler: async (ctx, args) => {
    if (args.candles.length > 1000) throw new Error("Send at most 1000 candles per request.");
    if (!tracked(args.instrument.market, args.instrument.symbol)) return 0;
    const inst = await upsertInstrument(ctx, args.instrument);
    const sorted = [...args.candles].sort((a, b) => a.t - b.t);
    for (const raw of sorted) {
      if (!(raw.h >= raw.l) || raw.c <= 0) continue;
      const c = { ...raw, t: raw.t * 1000 };
      if (args.interval === "5m") {
        await upsertCandle(ctx, inst.key, "5m", c.t, c, false);
        await upsertCandle(ctx, inst.key, "1h", Math.floor(c.t / HOUR) * HOUR, c, true);
        await upsertCandle(ctx, inst.key, "1d", Math.floor(c.t / DAY) * DAY, c, true);
      } else {
        await upsertCandle(ctx, inst.key, "1d", Math.floor(c.t / DAY) * DAY, c, false);
      }
    }
    const last = sorted[sorted.length - 1];
    if (last && (!inst.lastTime || last.t * 1000 >= inst.lastTime)) {
      const dayStart = Math.floor((last.t * 1000) / DAY) * DAY;
      const prevDay = await ctx.db
        .query("candles")
        .withIndex("by_inst_interval_t", (q) =>
          q.eq("instrumentKey", inst.key).eq("interval", "1d").lt("t", dayStart),
        )
        .order("desc")
        .first();
      await ctx.db.patch(inst._id, {
        lastPrice: last.c,
        lastTime: last.t * 1000,
        prevClose: prevDay?.c ?? inst.prevClose,
        updatedAt: Date.now(),
      });
    }
    return sorted.length;
  },
});

const signalArg = v.object({
  externalId: v.string(),
  market,
  symbol: v.string(),
  name: v.optional(v.string()),
  side,
  action: v.string(),
  strategy: v.string(),
  entry: v.number(),
  stop: v.optional(v.number()),
  target1: v.optional(v.number()),
  target2: v.optional(v.number()),
  confidence: v.number(),
  confidenceNote: v.optional(v.string()),
  holdMinutes: v.number(),
  holdLabel: v.string(),
  validFrom: v.number(),
  validUntil: v.number(),
  currency: v.string(),
  analytics,
});

export const signals = internalMutation({
  args: {
    source: v.union(v.literal("mt5"), v.literal("stock-ai"), v.literal("cycle")),
    items: v.array(signalArg),
    // When set, active signals from this source in these markets that are
    // missing from the batch are closed: the nightly plan is a full snapshot.
    snapshotMarkets: v.optional(v.array(market)),
    // A partial crypto run: only these symbols' older signals are closed.
    replaceFor: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { source, items: sent, snapshotMarkets, replaceFor }) => {
    if (sent.length > 500) throw new Error("Send at most 500 signals per request.");
    // Crypto signals come only from the DCA cycle engine, for its four coins.
    const items = sent.filter((s) => s.market !== "crypto" || (source === "cycle" && tracked(s.market, s.symbol)));
    const now = Date.now();
    const seen = new Set<string>();
    const created: Doc<"signals">[] = [];
    for (const s of items) {
      seen.add(s.externalId);
      const inst = await upsertInstrument(ctx, {
        market: s.market,
        symbol: s.symbol,
        name: s.name,
        currency: s.currency,
      });
      const doc = {
        source,
        instrumentKey: inst.key,
        market: s.market,
        symbol: s.symbol,
        side: s.side,
        action: s.action,
        strategy: s.strategy,
        entry: s.entry,
        stop: s.stop,
        target1: s.target1,
        target2: s.target2,
        confidence: Math.max(0, Math.min(100, s.confidence)),
        confidenceNote: s.confidenceNote,
        horizon: horizonFor(s.holdMinutes),
        holdLabel: s.holdLabel,
        validFrom: s.validFrom * 1000,
        validUntil: s.validUntil * 1000,
        currency: s.currency,
        analytics: s.analytics,
        updatedAt: now,
      };
      const existing = await ctx.db
        .query("signals")
        .withIndex("by_externalId", (q) => q.eq("externalId", s.externalId))
        .unique();
      if (existing) {
        // Never reopen a signal that already has an outcome. A cycle phase that
        // was only hidden by a gap in the data does come back.
        const resume = source === "cycle" && existing.outcomeR === undefined && existing.status !== "active";
        await ctx.db.patch(
          existing._id,
          existing.status === "active" ? doc : resume ? { ...doc, status: "active" as const, closedAt: undefined } : { updatedAt: now },
        );
      } else {
        // A cycle phase is news only when it changes what to do.
        const before = source === "cycle"
          ? await ctx.db
              .query("signals")
              .withIndex("by_instrument", (q) => q.eq("instrumentKey", inst.key))
              .order("desc")
              .filter((q) => q.and(q.eq(q.field("source"), "cycle"), q.neq(q.field("action"), "WAIT")))
              .first()
          : null;
        const news = source !== "cycle" || (s.market === "crypto" ? before?.action !== s.action : !!before && before.action !== s.action);
        const id = await ctx.db.insert("signals", { ...doc, externalId: s.externalId, status: "active", createdAt: now });
        if (news) created.push((await ctx.db.get(id))!);
      }
    }
    let closed = 0;
    for (const m of snapshotMarkets ?? (replaceFor ? (["crypto"] as const) : [])) {
      const active = await ctx.db
        .query("signals")
        .withIndex("by_status_market", (q) => q.eq("status", "active").eq("market", m))
        .collect();
      for (const a of active) {
        if (a.source === source && !seen.has(a.externalId) && (!replaceFor || replaceFor.includes(a.symbol))) {
          await ctx.db.patch(a._id, { status: "closed", closedAt: now, updatedAt: now });
          closed++;
        }
      }
    }
    // Alert followers about brand-new, still-live signals.
    const validated = new Set(
      (await ctx.db.query("readiness").collect()).filter((r) => r.decision === "pass").map((r) => r.market),
    );
    const notified = await deliver(
      ctx,
      signalEvents(created.filter((c) => c.validUntil > now), validated),
    );
    return { upserted: items.length, closed, notified };
  },
});

export const outcomes = internalMutation({
  args: {
    items: v.array(
      v.object({
        externalId: v.string(),
        status: v.union(v.literal("won"), v.literal("lost"), v.literal("expired"), v.literal("closed")),
        outcomePrice: v.optional(v.number()),
        outcomeR: v.optional(v.number()),
        closedAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, { items }) => {
    let n = 0;
    const events = [];
    for (const o of items) {
      const s = await ctx.db
        .query("signals")
        .withIndex("by_externalId", (q) => q.eq("externalId", o.externalId))
        .unique();
      if (!s) continue;
      // Only the first result for a signal is news.
      if (s.outcomeR === undefined) {
        const e = outcomeEvent(s, o.status, o.outcomeR, o.outcomePrice);
        if (e) events.push(e);
      }
      await ctx.db.patch(s._id, {
        status: o.status,
        outcomePrice: o.outcomePrice,
        outcomeR: o.outcomeR,
        closedAt: o.closedAt * 1000,
        updatedAt: Date.now(),
      });
      n++;
    }
    await deliver(ctx, events);
    return n;
  },
});

export const readiness = internalMutation({
  args: {
    items: v.array(
      v.object({
        market,
        stage: v.string(),
        percent: v.number(),
        decision: v.union(
          v.literal("not_started"),
          v.literal("continue"),
          v.literal("pass"),
          v.literal("fail"),
        ),
        etaDate: v.optional(v.number()),
        criteria: v.string(),
        tracks: v.array(track),
        notes: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, { items }) => {
    const events = [];
    for (const r of items) {
      const doc = {
        ...r,
        percent: Math.max(0, Math.min(100, r.percent)),
        etaDate: r.etaDate !== undefined ? r.etaDate * 1000 : undefined,
        updatedAt: Date.now(),
      };
      const existing = await ctx.db
        .query("readiness")
        .withIndex("by_market", (q) => q.eq("market", r.market))
        .unique();
      if (existing) await ctx.db.replace(existing._id, doc);
      else await ctx.db.insert("readiness", doc);
      if (existing?.decision !== r.decision) {
        const e = validationEvent(r.market, r.decision);
        if (e) events.push(e);
      }
    }
    await deliver(ctx, events);
    return items.length;
  },
});
