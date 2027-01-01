import { v } from "convex/values";
import { COINS, tracked, INDICATORS, MANUAL, PHASES, SCALE, scaleScore } from "../lib/cycle/assets";
import { analyse, RULES_VERSION, type IndicatorKey, type Phase, type Series } from "../lib/cycle/engine";
import { PLAN, simulate } from "../lib/cycle/simulate";
import { peak, ratios, type Ratios } from "../lib/cycle/ratios";
import { adjustNse, cutSince, highLine, phaseStart, stockSnapshot, toSignal, type Snapshot } from "../lib/cycle/signal";
import { moves, type Move } from "../lib/cycle/map";
import { votes } from "../lib/cycle/trend";
import { troubled } from "../lib/cycle/troubled";
import { typicalTurnover } from "../lib/cycle/liquidity";
import { assemble, blockchainChart, DAY, fearGreed, onChain, prices, type Chain } from "../lib/cycle/sources";
import { internal } from "./_generated/api";
import { marketsFor } from "./markets";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { approvedProfile, requireApproved } from "./lib/access";
import { deliverTo } from "./notifications";

/*
 * DCA cycle signals. Runs on the platform itself every hour:
 *  - crypto: fetches prices and on-chain data directly, so it doesn't depend
 *    on the nightly job
 *  - US and NSE: reads the daily candles the nightly job sends
 */

const TRACK_WEEKS = 52;

/** Both kinds of on-chain data are there: valuation and active addresses. */
const completeChain = (x: { key: string; rank?: number }[]) =>
  ["nupl", "address"].every((k) => x.some((i) => i.key === k && i.rank !== undefined));

type Row = {
  key: string; market: "us" | "nse" | "crypto"; symbol: string; name: string; currency: string;
  phase?: string; score?: number; up?: boolean; since: number; price?: number; asOf?: number; problem?: string;
  indicators: { key: string; value?: number; rank?: number }[]; sources: string[];
  startedAt: number; live?: { weeks: number; plan: number; plain: number };
  moves?: Move[]; votes?: number[]; ratios?: Ratios; peak?: { price: number; t: number }; turnover?: number;
  cutSince?: number; note?: string; rules?: number; test?: Snapshot["test"]; history?: { t: number; c: number; p: string }[];
};

const rowArg = v.object({
  key: v.string(),
  market: v.union(v.literal("us"), v.literal("nse"), v.literal("crypto")),
  symbol: v.string(),
  name: v.string(),
  currency: v.string(),
  phase: v.optional(v.string()),
  score: v.optional(v.number()),
  up: v.optional(v.boolean()),
  since: v.number(),
  price: v.optional(v.number()),
  asOf: v.optional(v.number()),
  problem: v.optional(v.string()),
  indicators: v.array(v.object({ key: v.string(), value: v.optional(v.number()), rank: v.optional(v.number()) })),
  sources: v.array(v.string()),
  startedAt: v.number(),
  live: v.optional(v.object({ weeks: v.number(), plan: v.number(), plain: v.number() })),
  cutSince: v.optional(v.number()),
  note: v.optional(v.string()),
  rules: v.optional(v.number()),
  test: v.optional(v.object({ from: v.number(), plan: v.number(), weekly: v.number(), mix: v.number(), planDrop: v.number(), weeklyDrop: v.number() })),
  history: v.optional(v.array(v.object({ t: v.number(), c: v.number(), p: v.string() }))),
  ratios: v.optional(v.object({ days: v.number(), sharpe: v.number(), sortino: v.number(), omega: v.number(), omegaTrim: v.number() })),
  peak: v.optional(v.object({ price: v.number(), t: v.number() })),
  turnover: v.optional(v.number()),
  votes: v.optional(v.array(v.number())),
  moves: v.optional(v.array(v.object({ t: v.number(), p: v.string() }))),
});

function toRow(x: Snapshot, startedAt: number, more: Partial<Row> = {}): Row {
  return {
    key: `${x.market}:${x.symbol}`, market: x.market, symbol: x.symbol, name: x.name ?? x.symbol, currency: x.currency,
    phase: x.phase ?? undefined, score: x.score ?? undefined, up: x.up ?? undefined, since: x.since,
    price: x.price ?? undefined, asOf: x.asOf ?? undefined, problem: x.problem,
    indicators: [], sources: [], startedAt, rules: RULES_VERSION, test: x.test, cutSince: x.cutSince, turnover: x.turnover, note: x.caution, moves: x.moves ?? [], ...more,
  };
}

export const started = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", "crypto")).collect()).map((r) => ({
      key: r.key, startedAt: r.startedAt, ready: r.phase !== undefined && r.rules === RULES_VERSION,
      asOf: r.asOf ?? 0,
      onChain: completeChain(r.indicators),
    })),
});

export const save = internalMutation({
  args: { rows: v.array(rowArg) },
  handler: async (ctx, { rows }) => {
    for (const r of rows) {
      const old = await ctx.db.query("cycle").withIndex("by_key", (q) => q.eq("key", r.key)).unique();
      const doc = { ...r, monday: old?.monday, startedAt: old?.phase && old.rules === r.rules ? old.startedAt : r.startedAt, updatedAt: Date.now() };
      if (!old) await ctx.db.insert("cycle", doc);
      // A failed fetch keeps the last good reading and says why it is old.
      else if (r.problem && old.phase && r.market === "crypto") await ctx.db.patch(old._id, { problem: r.problem });
      else await ctx.db.replace(old._id, doc);
    }
    if (rows.some((r) => r.market === "crypto")) {
      // The cycle engine owns crypto: retire signals from the old 604-pair model.
      const active = await ctx.db
        .query("signals")
        .withIndex("by_status_market", (q) => q.eq("status", "active").eq("market", "crypto"))
        .collect();
      for (const a of active) {
        if (a.source === "stock-ai") await ctx.db.patch(a._id, { status: "closed", closedAt: Date.now(), updatedAt: Date.now() });
      }
    }
  },
});

export const saveMood = internalMutation({
  args: { value: v.number(), label: v.string(), t: v.number() },
  handler: async (ctx, m) => {
    const old = await ctx.db.query("mood").first();
    if (old) await ctx.db.replace(old._id, m);
    else await ctx.db.insert("mood", m);
  },
});

export const refreshCrypto = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: string[]; failed: string[] }> => {
    const now = Date.now();
    const prior = new Map((await ctx.runQuery(internal.cycle.started, {})).filter((r) => r.ready).map((r) => [r.key, r.startedAt]));
    const before = new Map((await ctx.runQuery(internal.cycle.started, {})).map((r) => [r.key, r]));
    const rows: Row[] = [];
    const signals = [];
    const ok: string[] = [], failed: string[] = [];

    for (const coin of COINS) {
      const id = { market: "crypto" as const, symbol: coin.symbol, name: coin.name, currency: "USDT" };
      const key = `crypto:${coin.symbol}`;
      try {
        const { bars, source } = await prices(coin, now);
        const sources = [source];
        const chain: Chain = await onChain(coin.id).catch(() => new Map());
        const lastChain = Math.max(0, ...[...chain].filter(([, r]) => r.mvrv != null).map(([t]) => t));
        if (chain.size) sources.push("Coin Metrics");
        let fill;
        if (coin.id === "btc" && now - lastChain > 4 * DAY) {
          fill = await Promise.all([blockchainChart("mvrv"), blockchainChart("market-cap")])
            .then(([mvrv, mcap]) => ({ mvrv, mcap }))
            .catch(() => undefined);
          if (fill) sources.push("blockchain.com");
        }
        const s: Series = assemble(coin, bars, chain, now, fill);
        const n = s.t.length;
        if (!n || now - s.t[n - 1] > 3 * DAY) throw new Error("Prices are out of date");
        const startedAt = Math.min(prior.get(key) ?? Infinity, s.t[n - 1]);
        const tail = Math.max(400, Math.ceil((now - startedAt) / DAY) + 30);
        const { days, raw } = analyse(s, { bitcoin: coin.id === "btc", tail });
        const d = days[n - 1];
        if (!d.phase) throw new Error("Not enough history for a signal");
        const snap: Snapshot = { ...id, phase: d.phase, score: d.score, up: d.up, since: phaseStart(s.t, days), cutSince: cutSince(s.t, days), price: s.close[n - 1], asOf: s.t[n - 1] };
        const from = s.t.findIndex((t) => t >= startedAt);
        const plan = simulate(s.close, days, from, n - 1, PLAN);
        const plain = simulate(s.close, days, from, n - 1, null);
        const indicators = (Object.keys(INDICATORS) as IndicatorKey[]).flatMap((k) => {
          const x = raw[k];
          if (!x) return [];
          return [{ key: k, value: x[n - 1] ?? undefined, rank: d.ranks[k] ?? undefined }];
        });
        // Losing on-chain data can change the phase by itself. Keep the last
        // full reading for three days before going on with prices alone.
        const hasChain = completeChain(indicators);
        const was = before.get(key);
        if (coin.id !== "sol" && !hasChain && was?.onChain && now - was.asOf < 4 * DAY) {
          throw new Error("on-chain data is missing, so this is the last complete reading");
        }
        const note = coin.id !== "sol" && !hasChain ? "Some on-chain data is missing today, so this reading may differ from usual." : undefined;
        const top = peak(s.t, s.close);
        const nupl = indicators.find((x) => x.key === "nupl" && x.rank != null)?.value;
        const context = [
          ...(top ? [highLine(s.close[n - 1], top)] : []),
          ...(nupl != null ? [`Unrealised profit (NUPL) is ${Math.round(nupl * 100)}% of market value. It counts three times in the score`] : []),
        ];
        const used = indicators.filter((x) => x.rank != null).length;
        rows.push(toRow(snap, startedAt, {
          indicators, sources, note, ratios: ratios(s.close), peak: top, votes: votes(s.close)[n - 1] ?? undefined, moves: moves(s.t, days),
          history: s.t.slice(-365).flatMap((t, i) => {
            const j = n - Math.min(365, n) + i;
            const phase = days[j].phase;
            return phase ? [{ t, c: s.close[j], p: phase }] : [];
          }),
          live: { weeks: Math.floor((s.t[n - 1] - startedAt) / (7 * DAY)), plan: plan.multiple, plain: plain.multiple },
        }));
        signals.push(toSignal(snap, now, [`${used} indicators from your valuation sheet used`, ...context, ...(note ? [note] : [])])!);
        const send = bars.slice(prior.has(key) ? -10 : -900);
        for (let i = 0; i < send.length; i += 300) {
          await ctx.runMutation(internal.ingest.candles, {
            instrument: { market: "crypto", symbol: coin.symbol, name: coin.name, currency: "USDT" },
            interval: "1d",
            candles: send.slice(i, i + 300).map((b) => ({ t: b.t / 1000, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })),
          });
        }
        ok.push(coin.symbol);
      } catch (e) {
        const problem = `Couldn't refresh: ${e instanceof Error ? e.message : String(e)}`;
        rows.push(toRow({ ...id, phase: null, score: null, up: null, since: now, price: null, asOf: null, problem }, now));
        failed.push(coin.symbol);
      }
    }
    await ctx.runMutation(internal.cycle.save, { rows });
    // Information only, so a failure here must not hold up the signals.
    await fearGreed().then((m) => ctx.runMutation(internal.cycle.saveMood, m)).catch((e) => console.warn("Fear & Greed:", e instanceof Error ? e.message : e));
    if (signals.length) {
      await ctx.runMutation(internal.ingest.signals, {
        source: "cycle",
        items: signals,
        // Only a complete run may retire signals missing from it.
        ...(failed.length ? { replaceFor: ok.map((x) => `crypto:${x}`) } : { snapshotMarkets: ["crypto" as const] }),
      });
    }
    const live = rows.filter((r) => r.live);
    if (live.length) {
      const start = Math.min(...live.map((r) => r.startedAt));
      const weeks = Math.min(...live.map((r) => r.live!.weeks));
      await ctx.runMutation(internal.ingest.readiness, {
        items: [{
          market: "crypto",
          stage: "Backtested, tracked live",
          percent: Math.min(99, (weeks / TRACK_WEEKS) * 100),
          decision: "continue",
          etaDate: Math.floor((start + TRACK_WEEKS * 7 * DAY) / 1000),
          criteria: `DCA cycle plan for BTC, ETH, SOL and AAVE. The rules are fixed. They are followed on paper for ${TRACK_WEEKS} weeks and compared with buying the same amount every week. Passing is your decision; the platform never marks this as validated by itself.`,
          tracks: live.map((r) => ({
            name: r.name, current: r.live!.weeks, required: TRACK_WEEKS, unit: "weeks",
            note: `Each 1.00 saved is now worth ${r.live!.plan.toFixed(2)} on the plan, ${r.live!.plain.toFixed(2)} buying every week.`,
          })),
          notes: [],
        }],
      });
    }
    if (failed.length) console.error("Cycle refresh failed for", rows.filter((r) => r.problem).map((r) => `${r.symbol}: ${r.problem}`));
    return { ok, failed };
  },
});

/** A signal given before its company went on the troubled list: withdraw it at the next run, not the next price. */
function outdated(market: string, symbol: string, phase?: string) {
  const t = troubled(market, symbol);
  return !!t && !!phase && (!!t.suspended || PHASES[phase as Phase]?.side === "buy");
}

export const stockList = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out = [];
    const now = Date.now();
    for (const m of ["us", "nse"] as const) {
      const read = new Map((await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", m)).collect()).map((r) => [r.key, r]));
      const rows = await ctx.db.query("instruments").withIndex("by_market", (q) => q.eq("market", m)).collect();
      out.push(...rows.filter((i) => tracked(m, i.symbol)).map((i) => ({
        key: i.key, market: m, symbol: i.symbol, name: i.name, currency: i.currency, lastTime: i.lastTime ?? 0,
        due: ((r) => !r || !r.moves || r.rules !== RULES_VERSION || i.updatedAt >= r.updatedAt || now - r.updatedAt > DAY || outdated(m, i.symbol, r.phase))(read.get(i.key)),
      })));
    }
    return out;
  },
});

export const dailySeries = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const rows = await ctx.db
      .query("candles")
      .withIndex("by_inst_interval_t", (q) => q.eq("instrumentKey", key).eq("interval", "1d"))
      .order("desc")
      .take(1700);
    rows.reverse();
    return { t: rows.map((r) => r.t), close: rows.map((r) => r.c), volume: rows.map((r) => (r.v ? r.v * r.c : null)), turnover: typicalTurnover(rows) };
  },
});

export const refreshStocks = internalAction({
  args: {},
  handler: async (ctx): Promise<number> => {
    const now = Date.now();
    const snaps: Snapshot[] = [];
    const anchors = await ctx.runQuery(internal.plans.anchors, {});
    const splits: { id: Id<"dcaPlans">; factor: number }[] = [];
    const stocks = await ctx.runQuery(internal.cycle.stockList, {});
    const newest = (m: string) => Math.max(0, ...stocks.filter((x) => x.market === m).map((x) => x.lastTime));
    for (const i of stocks) {
      if (!i.due) continue; // no new prices since the last reading
      const { turnover, ...s }: Series & { turnover?: number } = await ctx.runQuery(internal.cycle.dailySeries, { key: i.key });
      for (const a of anchors.filter((x) => x.key === i.key)) {
        const checked = i.market === "nse" ? adjustNse(s) : s;
        const at = s.t.indexOf(a.t);
        if (at < 0 || ("unsure" in checked && checked.unsure)) continue;
        const factor = a.price / checked.close[at];
        if (Math.abs(factor - 1) > 0.03) splits.push({ id: a.id, factor });
      }
      snaps.push({ ...stockSnapshot({ market: i.market, symbol: i.symbol, name: i.name, currency: i.currency }, s, now, newest(i.market)), turnover });
    }
    if (!snaps.length) return 0;
    if (splits.length) await ctx.runMutation(internal.plans.foundSplits, { splits });
    await ctx.runMutation(internal.cycle.save, { rows: snaps.map((x) => toRow(x, now)) });
    await ctx.runMutation(internal.ingest.signals, {
      source: "cycle",
      items: snaps.flatMap((x) => toSignal(x, now) ?? []),
      replaceFor: snaps.map((x) => `${x.market}:${x.symbol}`),
    });
    return snaps.length;
  },
});

const ALERT = { crypto: "Crypto prices have stopped updating", us: "US prices have stopped updating", nse: "NSE prices have stopped updating" } as const;
const LIMIT_DAYS = { crypto: 2, us: 5, nse: 5 } as const;

/** Tells the admins when a market's prices stop, at most once every three days. */
export const health = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const admins = (await ctx.db.query("profiles").collect()).filter((p) => p.status === "approved" && p.role !== "trader");
    let sent = 0;
    for (const m of ["crypto", "us", "nse"] as const) {
      const rows = await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", m)).collect();
      // Coins are all essential, so the oldest counts; for stocks, the newest shows whether the job ran.
      const dates = rows.map((r) => r.asOf ?? 0);
      if (!dates.length) continue;
      const last = m === "crypto" ? Math.min(...dates) : Math.max(...dates);
      if (now - last <= (LIMIT_DAYS[m] + 1) * DAY) continue;
      const day = last ? new Date(last).toISOString().slice(0, 10) : "never";
      for (const a of admins) {
        const recent = await ctx.db
          .query("notifications")
          .withIndex("by_user_created", (q) => q.eq("userId", a.userId).gt("createdAt", now - 3 * DAY))
          .filter((q) => q.eq(q.field("title"), ALERT[m]))
          .first();
        if (recent) continue;
        sent += await deliverTo(ctx, a.userId, {
          kind: "validation", market: m, tone: "sell", title: ALERT[m],
          body: m === "crypto"
            ? `Last price: ${day}. Check the Convex logs for cycle:refreshCrypto.`
            : `Last price: ${day}. Check that the nightly job is running on the Mac.`,
        });
      }
    }
    return sent;
  },
});

// ---------------------------------------------------------------------------
// Read side and hand-recorded readings
// ---------------------------------------------------------------------------

export const crypto = query({
  args: {},
  handler: async (ctx) => {
    const p = await approvedProfile(ctx);
    if (!p) return null;
    const rows = await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", "crypto")).collect();
    const readings = await ctx.db.query("cycleReadings").withIndex("by_user_key", (q) => q.eq("userId", p.userId)).collect();
    return {
      coins: COINS.flatMap((c) => rows.find((r) => r.symbol === c.symbol) ?? []),
      mood: await ctx.db.query("mood").first().then((m) => m && { value: m.value, label: m.label, t: m.t }),
      readings: readings.map((r) => ({ key: r.key, label: r.label, at: r.at })),
    };
  },
});

/** Every tracked coin and stock with its phase, for the cycle map. */
export const map = query({
  args: { market: v.string() },
  handler: async (ctx, { market }) => {
    if (!(await approvedProfile(ctx))) return null;
    const out = [];
    for (const m of ["crypto", "us", "nse"] as const) {
      if (!marketsFor(market).includes(m)) continue;
      const rows = await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", m)).collect();
      out.push(...rows.filter((r) => tracked(m, r.symbol)).map((r) => ({
        key: r.key, market: m, symbol: r.symbol, name: r.name, phase: r.phase ?? null, since: r.since, asOf: r.asOf, moves: r.moves ?? [],
      })));
    }
    return out.sort((a, b) => a.market.localeCompare(b.market) || a.symbol.localeCompare(b.symbol));
  },
});

/** How the rules did on each stock's own stored prices, and overall. */
export const evidence = query({
  args: { market: v.union(v.literal("us"), v.literal("nse")) },
  handler: async (ctx, { market }) => {
    if (!(await approvedProfile(ctx))) return null;
    const rows = (await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", market)).collect()).filter((r) => tracked(market, r.symbol));
    const tested = rows.flatMap((r) => (r.test ? [{ symbol: r.symbol, name: r.name, ...r.test }] : []));
    tested.sort((a, b) => b.plan / b.weekly - a.plan / a.weekly);
    return {
      total: rows.length,
      withSignal: rows.filter((r) => r.phase).length,
      lastPrice: Math.max(0, ...rows.map((r) => r.asOf ?? 0)) || null,
      tested,
    };
  },
});

export const saveReading = mutation({
  args: { key: v.string(), label: v.string() },
  handler: async (ctx, { key, label }) => {
    const p = await requireApproved(ctx);
    if (!MANUAL.some((m) => m.key === key)) throw new Error("Unknown indicator.");
    if (label && scaleScore(label) == null) throw new Error(`Pick one of: ${SCALE.join(", ")}.`);
    const old = await ctx.db
      .query("cycleReadings")
      .withIndex("by_user_key", (q) => q.eq("userId", p.userId).eq("key", key))
      .unique();
    if (!label) {
      if (old) await ctx.db.delete(old._id);
    } else if (old) await ctx.db.patch(old._id, { label, at: Date.now() });
    else await ctx.db.insert("cycleReadings", { userId: p.userId, key, label, at: Date.now() });
  },
});
