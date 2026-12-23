/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import type { Phase } from "../lib/cycle/engine";
import { replay, weekOf, weekOrder, type Entry } from "../lib/cycle/myplan";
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

  test("following every order gives the same result as the backtest", () => {
    const cycle: Phase[] = ["SDCA_BUY", "LUMP_SUM", "DCA", "DCA_MANAGE", "DCA_SMALLCAPS", "SDCA_SELL", "CUT", "AVOID"];
    const close = Array.from({ length: 7 * 80 }, (_, i) => 100 * Math.exp(0.6 * Math.sin(i / 60)));
    const days = close.map((_, i) => ({ phase: cycle[Math.floor(i / 21) % 8] }));
    const bt = simulate(close, days, 7, close.length - 1, PLAN, 0);
    const entries: Entry[] = [];
    const start = { cash: 0, units: 0, price: 100 };
    for (let i = 7; i < close.length; i += 7) {
      const o = weekOrder(days[i - 1].phase, replay(start, entries), 100, close[i]);
      entries.push({ week: i, saved: 100, bought: o.buy, sold: o.sell, price: close[i], fee: 0 });
    }
    const s = replay(start, entries);
    const mine = s.cash + s.units * close[close.length - 1];
    expect(Math.abs(mine / bt.value - 1)).toBeLessThan(1e-4); // cents rounding only
    expect(s.putIn).toBe(bt.saved);
  });
});

describe("plans", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(MON + 6 * 3_600_000); });
  afterEach(() => vi.useRealTimers());

  test("order, record, once a week, undo", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await t.run(async (ctx) => { await ctx.db.insert("cycle", row()); });
    const id = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50, startCash: 200, startUnits: 0.01 });
    const get = async () => (await as.query(api.plans.mine, { now: Date.now() }))![0];
    expect(await get()).toMatchObject({ order: { buy: 70, sell: 0 }, cash: 200, putIn: 700 });

    await as.mutation(api.plans.record, { id, saved: 50, bought: 70, sold: 0, price: 50_000, fee: 0.1 });
    const after = await get();
    expect(after.order).toBeNull();
    expect(after.done).toEqual({ bought: 70, sold: 0 });
    expect(after.cash).toBeCloseTo(179.9, 6);
    expect(after.units).toBeCloseTo(0.0114, 9);
    await expect(as.mutation(api.plans.record, { id, saved: 50, bought: 0, sold: 0, price: 50_000, fee: 0 })).rejects.toThrow("already recorded");

    vi.setSystemTime(MON + 7 * DAY);
    await t.run(async (ctx) => { const c = await ctx.db.query("cycle").first(); await ctx.db.patch(c!._id, { asOf: Date.now() - DAY }); });
    expect((await get()).order).not.toBeNull();
    await expect(as.mutation(api.plans.record, { id, saved: 50, bought: 9999, sold: 0, price: 50_000, fee: 0 })).rejects.toThrow("more than this plan's cash");
    await expect(as.mutation(api.plans.record, { id, saved: 50, bought: 0, sold: 9999, price: 50_000, fee: 0 })).rejects.toThrow("more than you own");
    vi.setSystemTime(MON + 8 * 3_600_000);
    await as.mutation(api.plans.undo, { id });
    expect(await get()).toMatchObject({ order: { buy: 70 }, cash: 200 });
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
    await expect(b.as.mutation(api.plans.record, { id, saved: 1, bought: 0, sold: 0, price: 1, fee: 0 })).rejects.toThrow("isn't yours");
    expect(await t.query(api.plans.mine, { now: Date.now() })).toBeNull();
  });

  test("Monday reminder lists only what is still to do", async () => {
    const t = convexTest(schema, modules);
    const { as } = await user(t, "ephraimlichuma.w@gmail.com");
    await user(t, "b@example.com");
    await t.run(async (ctx) => {
      await ctx.db.insert("cycle", row());
      await ctx.db.insert("cycle", row({ key: "nse:SCOM", market: "nse", symbol: "SCOM", name: "Safaricom", currency: "KES", price: 20, phase: "AVOID" }));
    });
    const btc = await as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 50, startCash: 100 });
    await as.mutation(api.plans.save, { key: "nse:SCOM", weekly: 1000 });
    expect(await t.mutation(internal.plans.remind, {})).toBe(1);
    expect((await as.query(api.notifications.inbox, {}))!.items[0].body).toBe("BTC: buy USDT 60.00\nSCOM: buy nothing, keep the cash");
    await as.mutation(api.plans.record, { id: btc, saved: 50, bought: 60, sold: 0, price: 50_000, fee: 0 });
    await t.mutation(internal.plans.remind, {});
    expect((await as.query(api.notifications.inbox, {}))!.items.map((i) => i.body)).toContain("SCOM: buy nothing, keep the cash");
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
