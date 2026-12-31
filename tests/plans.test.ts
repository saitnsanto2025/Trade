/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import type { Phase } from "../lib/cycle/engine";
import { analyse } from "../lib/cycle/engine";
import { replay, weekOf, weekOrder, WEEK, type Entry, type Plan } from "../lib/cycle/myplan";
import { adjustNse, cutSince, stockSnapshot } from "../lib/cycle/signal";
import { PLAN, simulate } from "../lib/cycle/simulate";

const modules = import.meta.glob("../convex/**/*.ts");
const DAY = 86_400_000;
const MON = Date.UTC(2026, 11, 21); // a Monday

async function user(t: ReturnType<typeof convexTest>, email: string, approve = true) {
  const id = await t.run(async (ctx) => {
    const u = await ctx.db.insert("users", { email });
    const p = await ensureProfile(ctx, u, { email });
    if (approve && p) await ctx.db.patch(p, { status: "approved" });
    return u;
  });
  return { id, as: t.withIdentity({ subject: `${id}|s` }) };
}
const row = (over: Record<string, unknown> = {}) => ({
  key: "crypto:BTCUSDT", market: "crypto" as const, symbol: "BTCUSDT", name: "Bitcoin", currency: "USDT", phase: "SDCA_BUY", score: 7, up: false,
  since: MON - 30 * DAY, price: 50_000, asOf: Date.now() - DAY, indicators: [], sources: [], startedAt: MON, updatedAt: MON, ...over,
});

describe("plan arithmetic", () => {
  test("weeks start on Monday", () => {
    expect(weekOf(MON)).toBe(MON);
    expect(weekOf(MON - 1)).toBe(MON - 7 * DAY);
    expect(weekOf(MON + 6.9 * DAY)).toBe(MON);
  });

  test("following every order gives the backtest's result, costs included", () => {
    const cycle: Phase[] = ["SDCA_BUY", "LUMP_SUM", "DCA", "DCA_MANAGE", "DCA_SMALLCAPS", "SDCA_SELL", "CUT", "AVOID"];
    const close = Array.from({ length: 7 * 80 }, (_, i) => 100 * Math.exp(0.6 * Math.sin(i / 60)));
    const days = close.map((_, i) => ({ phase: cycle[Math.floor(i / 21) % 8] }));
    const t = close.map((_, i) => MON - 7 * DAY + i * DAY);
    const cost = 0.002;
    const bt = simulate(close, days, 7, close.length - 1, PLAN, cost);
    const plan: Plan = { startWeek: MON, startCash: 0, startUnits: 0, startPrice: close[7], rates: [{ week: MON, weekly: 100 }], prices: [] };
    const entries: Entry[] = [];
    for (let i = 7; i < close.length; i += 7) {
      const cut = cutSince(t.slice(0, i), days.slice(0, i) as never) !== undefined;
      const o = weekOrder(days[i - 1].phase, cut, replay(plan, entries, t[i]), 100, close[i]);
      if (o.sell > 0) entries.push({ kind: "sell", at: t[i], money: o.sell * (1 - cost), units: o.sellUnits });
      else if (o.buy > 0) entries.push({ kind: "buy", at: t[i], money: o.buy, units: (o.buy * (1 - cost)) / close[i] });
    }
    const s = replay(plan, entries, t[t.length - 1]);
    expect(Math.abs((s.cash + s.units * close[close.length - 1]) / bt.value - 1)).toBeLessThan(2e-4); // cents rounding only
    expect(s.putIn).toBe(bt.saved);
  });

  test("on real rules, a late sale is only ever due when the backtest holds nothing", () => {
    let x = 5, px = 100;
    const close = Array.from({ length: 2500 }, (_, i) => { x = (x * 16807) % 2147483647; px *= Math.exp(0.004 * Math.sin(i / 220) + 0.05 * (x / 2147483647 - 0.5)); return px; });
    const t = close.map((_, i) => MON + i * DAY);
    const { days } = analyse({ t, close });
    let due = 0;
    for (let start = 0; start < 7; start++) {
      let units = 0;
      for (let i = 400 + start; i < close.length; i += 7) {
        const p = days[i - 1].phase!;
        const cut = cutSince(t.slice(0, i), days.slice(0, i)) !== undefined;
        if (cut && p !== "CUT") { due++; expect(units).toBe(0); }
        units = units * (1 - PLAN.sell[p]) + PLAN.invest[p];
      }
    }
    expect(due).toBeGreaterThan(20);
  });

  describe("NSE jumps", () => {
    const n = 600;
    const t: number[] = [];
    for (let d = Date.now() - DAY; t.length < n; d -= DAY) if (![0, 6].includes(new Date(d).getUTCDay())) t.unshift(d);
    const base = t.map((_, i) => 20 + 3 * Math.sin(i / 50) + i / 100);
    const id = { market: "nse" as const, symbol: "KCB", currency: "KES" };
    const read = (close: number[], tt = t) => stockSnapshot(id, { t: tt, close }, Date.now());

    test("a bonus issue or split is not a bargain", () => {
      for (const ratio of [2 / 3, 5 / 6, 0.5, 0.1]) {
        const x = read(base.map((c, i) => (i >= 580 ? c * ratio : c)));
        expect(x.phase).toBe(read(base).phase);
        expect(x.score).toBeCloseTo(read(base).score!, 0);
      }
    });
    test("one wrong price changes nothing, wherever it is", () => {
      for (const at of [540, 590, 594]) for (const k of [0.84, 0.1, 1.4]) {
        const x = read(base.map((c, i) => (i === at ? c * k : c)));
        expect(x).toMatchObject({ phase: read(base).phase });
        expect(x.score).toBeCloseTo(read(base).score!, 0);
      }
    });
    test("a fresh jump gives no signal until it is clear", () => {
      const x = read(base.map((c, i) => (i >= 598 ? c * 0.66 : c)));
      expect(x.phase).toBeNull();
      expect(x.problem).toContain("may be a bonus issue");
    });
    test("a 1-for-5 bonus is still caught when the price then rises", () => {
      const x = read(base.map((c, i) => (i >= 580 ? c * (5 / 6) * Math.min(1.08, 1 + 0.016 * (i - 580)) : c)));
      expect(x.phase).not.toBe("SDCA_BUY");
      expect(x.score!).toBeGreaterThan(40);
    });
    test("a big move after missed trading days: no signal while recent, taken as real later", () => {
      const without = (at: number, k: number) => {
        const keep = (_: unknown, i: number) => i !== at - 1;
        return { t: t.filter(keep), close: base.map((c, i) => (i >= at ? c * k : c)).filter(keep) };
      };
      const recent = without(585, 5 / 6);
      expect(read(recent.close, recent.t).problem).toContain("may be a bonus issue");
      const old = adjustNse(without(500, 0.8));
      expect(old.unsure).toBeUndefined();
      expect(old.close[0]).toBe(base[0]);
    });
  });
});

describe("plans", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(MON + 6 * 3_600_000); });
  afterEach(() => vi.useRealTimers());

  const setRow = (t: ReturnType<typeof convexTest>, over: Record<string, unknown>) =>
    t.run(async (ctx) => { const c = await ctx.db.query("cycle").first(); await ctx.db.patch(c!._id, { asOf: Date.now() - DAY, ...over }); });

  test("order, record with a fee, once a week, undo", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50, startCash: 200, startUnits: 0.01 });
    const get = async () => (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(await get()).toMatchObject({ order: { buy: 70, sell: 0 }, cash: 250, putIn: 750 });

    await as.mutation(api.plans.record, { id, kind: "buy", money: 70, units: 0.001398 });
    const after = await get();
    expect(after).toMatchObject({ order: null, done: { bought: 70, sold: 0 }, cash: 180 });
    expect(after.units).toBeCloseTo(0.011398, 9);
    await expect(as.mutation(api.plans.record, { id, kind: "sell", money: 9999, units: 5 })).rejects.toThrow("correct your balances");
    await as.mutation(api.plans.undo, { id });
    expect(await get()).toMatchObject({ order: { buy: 70 }, cash: 250 });
  });

  test("a first order plus its fee can be recorded; the extra counts as money put in", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 100 });
    await as.mutation(api.plans.record, { id, kind: "buy", money: 100.1, units: 0.002 });
    const p = (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(p.cash).toBe(0);
    expect(p.putIn).toBeCloseTo(100.1, 9);
  });

  test("weeks nobody recorded still count, and can be corrected", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ phase: "AVOID" })); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 100 });
    vi.setSystemTime(MON + 20 * WEEK + 3_600_000);
    await setRow(t, { phase: "LUMP_SUM" });
    const get = async () => (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(await get()).toMatchObject({ unrecorded: 20, cash: 2100, order: { buy: 1100 } });
    await as.mutation(api.plans.record, { id, kind: "fix", money: 300, units: 0 });
    expect(await get()).toMatchObject({ cash: 300, putIn: 300, order: { buy: 200 } }); // a correction isn't this week's order
  });

  test("a missed cut stays due until it is sold", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ phase: "DCA" })); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 100, startUnits: 0.1 });
    await as.mutation(api.plans.record, { id, kind: "buy", money: 100, units: 0.002 });
    const get = async () => (await as.query(api.plans.mine, { now: Date.now() }))![0];
    // The trend breaks later the same week: nothing to do yet, but it is announced.
    await setRow(t, { phase: "CUT", cutSince: MON + 2 * DAY });
    expect(await get()).toMatchObject({ order: null, sellNext: true });
    // Three weeks later, long after the cut phase ended.
    vi.setSystemTime(MON + 3 * WEEK);
    await setRow(t, { phase: "AVOID", cutSince: MON + 2 * DAY });
    const p = await get();
    expect(p.order).toMatchObject({ buy: 0, all: true });
    expect(p.order!.sellUnits).toBeCloseTo(0.102, 9);
    await as.mutation(api.plans.record, { id, kind: "sell", money: 4900, units: p.units });
    expect(await get()).toMatchObject({ units: 0, sellNext: false });
  });

  test("a split blocks the order until the owner confirms the new count", async () => {
    vi.useRealTimers();
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    const end = Math.floor(Date.now() / DAY) * DAY - DAY;
    const send = (k: number) => t.mutation(internal.ingest.candles, {
      instrument: { market: "us", symbol: "NVDA", currency: "USD" }, interval: "1d",
      candles: Array.from({ length: 400 }, (_, i) => { const c = (200 + 10 * Math.sin(i / 30)) * k; return { t: (end - (399 - i) * DAY) / 1000, o: c, h: c, l: c, c, v: 1000 }; }),
    });
    await send(1);
    await t.action(internal.cycle.refreshStocks, {});
    const id = await as.mutation(api.plans.save, { key: "us:NVDA", weekly: 100, startUnits: 10 });
    const get = async () => (await as.query(api.plans.mine, { now: Date.now() }))![0];
    const before = await get();
    expect(before.split).toBeNull();

    await send(0.1); // 10-for-1, history restated
    await t.action(internal.cycle.refreshStocks, {});
    const asked = await get();
    expect(asked.split).toBeCloseTo(10, 6);
    expect(asked.order).toBeNull();
    await t.mutation(internal.plans.remind, {});
    expect((await as.query(api.notifications.inbox, {}))!.items.find((n) => n.plan)!.body).toContain("may have split");

    await as.mutation(api.plans.record, { id, kind: "split", money: 0, units: 10 });
    const after = await get();
    expect(after).toMatchObject({ split: null, units: 100, putIn: before.putIn, done: null });
    expect(after.order).not.toBeNull(); // confirming a split isn't this week's trade
    await as.mutation(api.plans.undo, { id });
    expect(await get()).toMatchObject({ split: 10, units: 10, order: null }); // asked again
    await expect(as.mutation(api.plans.record, { id, kind: "fix", money: 0, units: 100 })).rejects.toThrow("First answer whether it split");
    await as.mutation(api.plans.record, { id, kind: "split", money: 0, units: 10 });
    expect(after.cash + after.units * after.price!).toBeCloseTo(before.cash + before.units * before.price!, 4);
    await t.run(async (ctx) => { for (const i of await ctx.db.query("instruments").collect()) await ctx.db.patch(i._id, { updatedAt: Date.now() + 1000 }); });
    await t.action(internal.cycle.refreshStocks, {});
    expect((await get()).split).toBeNull(); // asked once
  });

  test("adding units already owned is not a profit", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 600 });
    await as.mutation(api.plans.record, { id, kind: "fix", money: 600, units: 0.1 });
    const p = (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(p.putIn).toBe(5600);
    expect(p.cash + p.units * p.price!).toBe(5600);
  });

  test("a long Monday message puts sales first", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    for (let i = 0; i < 10; i++) {
      const symbol = `S${i}`;
      await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ key: `us:${symbol}`, market: "us", symbol, currency: "USD", ...(i === 9 ? { phase: "AVOID", cutSince: MON - DAY } : {}) })); });
      await as.mutation(api.plans.save, { key: `us:${symbol}`, weekly: 10, startUnits: 1 });
    }
    await t.mutation(internal.plans.remind, {});
    expect((await as.query(api.notifications.inbox, {}))!.items.find((i) => i.plan)!.body.split("\n")[0]).toContain("S9: sell everything");
  });

  test("missing data is said on the plan and in the Monday message", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ problem: "Couldn't refresh: x" })); });
    await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 100 });
    expect((await as.query(api.plans.mine, { now: Date.now() }))![0].warning).toContain("Couldn't refresh");
    await t.mutation(internal.plans.remind, {});
    expect((await as.query(api.notifications.inbox, {}))!.items.find((i) => i.plan)!.body).toBe("BTC: buy USDT 100.00 (some data is missing, check the app)");
  });

  test("every morning each followed market gets one message, saying what changed", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await as.mutation(api.notifications.savePrefs, { markets: ["nse"], newSignals: true, outcomes: true, validation: true, minConfidence: 0 });
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ key: "nse:SCOM", market: "nse", symbol: "SCOM", phase: "DCA", asOf: MON - DAY })); });
    const bodies: string[] = [];
    for (const [day, phase] of [[0, "DCA"], [1, "DCA"], [2, "CUT"], [3, "CUT"]] as const) { // Monday to Thursday
      vi.setSystemTime(MON + day * DAY + 5 * 3_600_000);
      await setRow(t, { phase });
      expect(await t.mutation(internal.plans.remind, {})).toBe(1);
      const [n] = (await as.query(api.notifications.inbox, {}))!.items;
      expect(n).toMatchObject({ title: "NSE Kenya today", market: "nse" });
      bodies.push(n.body);
    }
    expect(bodies).toEqual([
      "No changes since the last update.\n1 to buy, 0 to sell, 0 to stay out of. Prices to 20 Dec.",
      "No changes since the last update.\n1 to buy, 0 to sell, 0 to stay out of. Prices to 21 Dec.",
      "Now sell: SCOM\n0 to buy, 1 to sell, 0 to stay out of. Prices to 22 Dec.",
      "No changes since the last update.\n0 to buy, 1 to sell, 0 to stay out of. Prices to 23 Dec.",
    ]);
    await as.mutation(api.notifications.savePrefs, { markets: ["nse"], newSignals: false, outcomes: true, validation: true, minConfidence: 0 });
    expect(await t.mutation(internal.plans.remind, {})).toBe(0);
  });

  test("a plan's order is repeated daily until recorded, not given again", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => {
      await ctx.db.insert("cycle", row());
      await ctx.db.insert("cycle", row({ key: "nse:SCOM", market: "nse", symbol: "SCOM", name: "Safaricom", currency: "KES", price: 20, phase: "AVOID" }));
    });
    const btc = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50, startCash: 100 });
    await as.mutation(api.plans.save, { key: "nse:SCOM", weekly: 1000 });
    const plan = async (day: number) => {
      vi.setSystemTime(MON + day * DAY + 5 * 3_600_000);
      await setRow(t, { asOf: Date.now() - DAY });
      const before = Date.now();
      await t.mutation(internal.plans.remind, {});
      return (await as.query(api.notifications.inbox, {}))!.items.filter((i) => i.plan && i.createdAt >= before).map((i) => [i.title, i.body]);
    };
    expect(await plan(0)).toEqual([["Your DCA plan this week", "BTC: buy USDT 60.00\nSCOM: buy nothing, keep the cash"]]);
    expect(await plan(1)).toEqual([["Still to do in your DCA plan this week", "BTC: buy USDT 60.00"]]);
    expect(await plan(2)).toEqual([["Still to do in your DCA plan this week", "BTC: buy USDT 60.00"]]);
    await as.mutation(api.plans.record, { id: btc, kind: "buy", money: 60, units: 0.0012 });
    expect(await plan(3)).toEqual([]);
  });

  test("changing the weekly amount leaves past weeks alone", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 100 });
    vi.setSystemTime(MON + 2 * WEEK);
    await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 10 });
    expect((await as.query(api.plans.mine, { now: Date.now() }))![0].putIn).toBe(210);
  });

  test("a DCA signal never shows another model's validation", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.mutation(internal.ingest.readiness, { items: [{ market: "us", stage: "x", percent: 100, decision: "pass", criteria: "", tracks: [], notes: [] }] });
    const now = Math.floor(Date.now() / 1000);
    const sig = (externalId: string, strategy: string) => ({
      externalId, market: "us" as const, symbol: "AAPL", side: "sell" as const, action: "SELL", strategy, entry: 1, confidence: 50,
      holdMinutes: 60, holdLabel: "x", validFrom: now, validUntil: now + 9999, currency: "USD", analytics: {},
    });
    await t.mutation(internal.ingest.signals, { source: "cycle", items: [sig("a", "DCA cycle")] });
    await t.mutation(internal.ingest.signals, { source: "stock-ai", items: [sig("b", "Swing 5d")] });
    const board = (await as.query(api.signals.board, { market: "us", horizon: "all" }))!;
    expect(board.find((s) => s.strategy === "DCA cycle")).toMatchObject({ validated: false, readinessPercent: 0 });
    expect(board.find((s) => s.strategy === "Swing 5d")).toMatchObject({ validated: true });
  });

  test("old prices give no order", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row({ asOf: Date.now() - 6 * DAY })); });
    await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50 });
    const p = (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(p.order).toBeNull();
    expect(p.problem).toContain("out of date");
  });

  test("plans are private", async () => {
    const t = convexTest(schema, modules);
    const a = await user(t, "ephraimlichuma.w@gmail.com");
    const b = await user(t, "b@example.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    const id = await a.as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50 });
    expect(await b.as.query(api.plans.mine, { now: Date.now() })).toEqual([]);
    await expect(b.as.mutation(api.plans.remove, { id })).rejects.toThrow("isn't yours");
    await expect(b.as.mutation(api.plans.record, { id, kind: "skip", money: 0, units: 0 })).rejects.toThrow("isn't yours");
    expect(await t.query(api.plans.mine, { now: Date.now() })).toBeNull();
  });

  test("the crypto message names each coin's phase", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    expect(await t.mutation(internal.plans.remind, {})).toBe(3);
    const items = (await as.query(api.notifications.inbox, {}))!.items;
    expect(items.find((i) => i.market === "crypto")!.body).toBe("No changes since the last update.\nBitcoin: Strategic DCA buys\nEthereum: no signal\nSolana: no signal\nAave: no signal");
    expect(items.find((i) => i.market === "us")!.body).toBe("No signals this morning: prices are out of date.");
  });

  test("admins, and only admins, hear once when prices stop", async () => {
    const t = convexTest(schema, modules);
    const admin = await user(t, "ephraimlichuma.w@gmail.com");
    const trader = await user(t, "b@example.com");
    await t.run(async (ctx) => {
      await ctx.db.insert("cycle", row());
      await ctx.db.insert("cycle", row({ key: "us:AAPL", market: "us", symbol: "AAPL", asOf: Date.now() - 12 * DAY }));
    });
    expect(await t.mutation(internal.cycle.health, {})).toBe(1);
    expect(await t.mutation(internal.cycle.health, {})).toBe(0);
    expect((await admin.as.query(api.notifications.inbox, {}))!.items[0].title).toBe("US prices have stopped updating");
    expect((await trader.as.query(api.notifications.inbox, {}))!.items).toHaveLength(0);
  });
});
