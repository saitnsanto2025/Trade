/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { ensureProfile } from "../convex/lib/access";
import { HIDDEN_MARKETS } from "../lib/markets";
import schema from "../convex/schema";

HIDDEN_MARKETS.length = 0; // these tests cover every market; hidden.test.ts covers hiding
const modules = import.meta.glob("../convex/**/*.ts");
const NOW_S = Math.floor(Date.now() / 1000);

async function user(t: ReturnType<typeof convexTest>, email: string) {
  const userId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("users", { email });
    await ensureProfile(ctx, id, { email });
    return id;
  });
  return { userId, as: t.withIdentity({ subject: `${userId}|session1` }) };
}

describe("access", () => {
  test("super admin email is approved automatically; others wait", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "EphraimLichuma.W@gmail.com".toLowerCase());
    const stranger = await user(t, "someone@example.com");
    expect((await boss.as.query(api.users.me, {}))?.role).toBe("superadmin");
    expect((await boss.as.query(api.users.me, {}))?.status).toBe("approved");
    expect((await stranger.as.query(api.users.me, {}))?.status).toBe("pending");
    // Pending users see no data.
    expect(await stranger.as.query(api.markets.overview, {})).toBeNull();
    await expect(stranger.as.query(api.users.listAccess, {})).rejects.toThrow();
  });

  test("a second account with the super admin email does not become super admin", async () => {
    const t = convexTest(schema, modules);
    await user(t, "ephraimlichuma.w@gmail.com");
    const dup = await user(t, "ephraimlichuma.w@gmail.com");
    expect((await dup.as.query(api.users.me, {}))?.role).toBe("trader");
    expect((await dup.as.query(api.users.me, {}))?.status).toBe("pending");
  });

  test("approve, invite, and admin-only rules", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const a = await user(t, "a@example.com");
    const list = await boss.as.query(api.users.listAccess, {});
    const aProfile = list.people.find((p) => p.email === "a@example.com")!;
    await boss.as.mutation(api.users.decide, { profileId: aProfile.id as Id<"profiles">, status: "approved" });
    expect((await a.as.query(api.users.me, {}))?.status).toBe("approved");

    // A trader can't manage people.
    await expect(a.as.mutation(api.users.invite, { email: "x@example.com", role: "trader" })).rejects.toThrow();

    // Make A an admin; A can invite traders but not admins.
    await boss.as.mutation(api.users.setRole, { profileId: aProfile.id as Id<"profiles">, role: "admin" });
    await a.as.mutation(api.users.invite, { email: "Invited@Example.com", role: "trader" });
    await expect(a.as.mutation(api.users.invite, { email: "y@example.com", role: "admin" })).rejects.toThrow();

    // The invited person is approved as soon as they sign up.
    const inv = await user(t, "invited@example.com");
    expect((await inv.as.query(api.users.me, {}))?.status).toBe("approved");

    // Nobody can revoke the super admin.
    const bossProfile = (await boss.as.query(api.users.listAccess, {})).people.find((p) => p.role === "superadmin")!;
    await expect(
      a.as.mutation(api.users.decide, { profileId: bossProfile.id as Id<"profiles">, status: "revoked" }),
    ).rejects.toThrow();
  });

  test("settings are validated", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const base = { capitalUsd: 5000, capitalKes: 250000, riskPct: 1, maxPositionPct: 25, derivMultiplier: 100, defaultMarket: "deriv", defaultTimeframe: "4h" };
    await boss.as.mutation(api.users.saveSettings, base);
    expect((await boss.as.query(api.users.me, {}))?.settings.capitalUsd).toBe(5000);
    await expect(boss.as.mutation(api.users.saveSettings, { ...base, riskPct: 50 })).rejects.toThrow();
  });
});

describe("ingest and read", () => {
  test("signals, readiness and board", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    await t.mutation(internal.ingest.readiness, {
      items: [
        {
          market: "crypto",
          stage: "Forward validation",
          percent: 42,
          decision: "continue",
          etaDate: NOW_S + 90 * 86400,
          criteria: "40 matured signal dates per track",
          tracks: [{ name: "Swing20 Alpha", current: 17, required: 40, unit: "signal dates" }],
          notes: [],
        },
      ],
    });
    const sig = {
      market: "crypto" as const,
      symbol: "SOLUSDT",
      side: "buy" as const,
      action: "BUY",
      strategy: "Swing20",
      entry: 150,
      stop: 140,
      target1: 170,
      confidence: 78,
      holdMinutes: 20 * 1440,
      holdLabel: "20 days",
      validFrom: NOW_S,
      validUntil: NOW_S + 20 * 86400,
      currency: "USDT",
      analytics: { reasons: ["Top 5 by Swing20 Alpha"], rank: 2, rankOf: 180 },
    };
    await t.mutation(internal.ingest.signals, {
      source: "cycle",
      items: [
        { ...sig, externalId: "crypto:swing:SOLUSDT:2026-12-14" },
        { ...sig, externalId: "crypto:swing:ETHUSDT:2026-12-14", symbol: "ETHUSDT", confidence: 61 },
      ],
      snapshotMarkets: ["crypto"],
    });

    const board = await boss.as.query(api.signals.board, { market: "all", horizon: "all" });
    expect(board!.map((s) => s.symbol)).toEqual(["SOLUSDT", "ETHUSDT"]); // by confidence
    expect(board![0].horizon).toBe("1m");
    expect(board![0].validated).toBe(false);
    expect(board![0].readinessPercent).toBe(42);
    expect((await boss.as.query(api.signals.board, { market: "all", horizon: "1w" }))!.length).toBe(0);

    // Next night's snapshot drops ETH: it is closed, SOL stays.
    await t.mutation(internal.ingest.signals, {
      source: "cycle",
      items: [{ ...sig, externalId: "crypto:swing:SOLUSDT:2026-12-14" }],
      snapshotMarkets: ["crypto"],
    });
    const after = await boss.as.query(api.signals.board, { market: "crypto", horizon: "all" });
    expect(after!.map((s) => s.symbol)).toEqual(["SOLUSDT"]);

    const ov = await boss.as.query(api.markets.overview, {});
    const crypto = ov!.find((m) => m.market === "crypto")!;
    expect(crypto.readiness.percent).toBe(42);
    expect(crypto.buys).toBe(1);
    expect(ov!.find((m) => m.market === "nse")!.readiness.decision).toBe("not_started");
  });

  test("outcomes feed the track record and never reopen", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const base = {
      market: "deriv" as const,
      symbol: "R_75",
      side: "sell" as const,
      action: "SELL",
      strategy: "Advanced scalping",
      entry: 100,
      stop: 101,
      target1: 98,
      confidence: 70,
      holdMinutes: 240,
      holdLabel: "Up to 4 hours",
      validFrom: NOW_S,
      validUntil: NOW_S + 4 * 3600,
      currency: "USD",
      analytics: {},
    };
    await t.mutation(internal.ingest.signals, {
      source: "mt5",
      items: [
        { ...base, externalId: "mt5:R_75:1" },
        { ...base, externalId: "mt5:R_75:2" },
      ],
    });
    await t.mutation(internal.ingest.outcomes, {
      items: [
        { externalId: "mt5:R_75:1", status: "won", outcomePrice: 98, outcomeR: 2, closedAt: NOW_S },
        { externalId: "mt5:R_75:2", status: "lost", outcomePrice: 101, outcomeR: -1, closedAt: NOW_S },
      ],
    });
    // Re-sending the signal doesn't reopen it.
    await t.mutation(internal.ingest.signals, { source: "mt5", items: [{ ...base, externalId: "mt5:R_75:1" }] });
    const perf = await boss.as.query(api.markets.performance, { market: "deriv" });
    expect(perf).toMatchObject({ trades: 2, won: 1, winRate: 0.5, avgR: 0.5, totalR: 1 });
    expect((await boss.as.query(api.signals.board, { market: "deriv", horizon: "all" }))!.length).toBe(0);
    const hist = await boss.as.query(api.signals.forInstrument, { instrumentKey: "deriv:R_75" });
    expect(hist!.map((h) => h.status).sort()).toEqual(["lost", "won"]);
  });

  test("5-minute candles roll up into hourly and daily bars", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const start = Math.floor(NOW_S / 86400) * 86400 - 86400; // yesterday 00:00 UTC
    const candles = Array.from({ length: 24 }, (_, i) => ({
      t: start + i * 300,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 100.5 + i,
    }));
    await t.mutation(internal.ingest.candles, {
      instrument: { market: "deriv", symbol: "R_75", currency: "USD" },
      interval: "5m",
      // Out of order on purpose.
      candles: [...candles.slice(12), ...candles.slice(0, 12)],
    });
    const hourly = await t.run(async (ctx) =>
      ctx.db
        .query("candles")
        .withIndex("by_inst_interval_t", (q) => q.eq("instrumentKey", "deriv:R_75").eq("interval", "1h"))
        .collect(),
    );
    expect(hourly.length).toBe(2);
    expect(hourly[0]).toMatchObject({ o: 100, h: 112, l: 99, c: 111.5 });
    expect(hourly[1]).toMatchObject({ o: 112, h: 124, l: 111, c: 123.5 });
    const daily = await t.run(async (ctx) =>
      ctx.db
        .query("candles")
        .withIndex("by_inst_interval_t", (q) => q.eq("instrumentKey", "deriv:R_75").eq("interval", "1d"))
        .collect(),
    );
    expect(daily).toHaveLength(1);
    expect(daily[0]).toMatchObject({ o: 100, h: 124, l: 99, c: 123.5 });

    const range = await boss.as.query(api.candles.range, { instrumentKey: "deriv:R_75", timeframe: "4h" });
    expect(range!.interval).toBe("5m");
    expect(range!.candles.length).toBe(24);
    expect(range!.instrument?.lastPrice).toBe(123.5);
  });

  test("daily-only markets fall back to daily bars on short timeframes", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const day0 = Math.floor(NOW_S / 86400) * 86400 - 30 * 86400;
    await t.mutation(internal.ingest.candles, {
      instrument: { market: "nse", symbol: "BAT", name: "BAT Kenya", currency: "KES" },
      interval: "1d",
      candles: Array.from({ length: 30 }, (_, i) => ({ t: day0 + i * 86400, o: 400, h: 410, l: 395, c: 405 + i, v: 1000 })),
    });
    const r = await boss.as.query(api.candles.range, { instrumentKey: "nse:BAT", timeframe: "4h" });
    expect(r!.interval).toBe("1d");
    expect(r!.fallback).toBe(true);
    expect(r!.candles).toHaveLength(30);
    expect(r!.instrument?.prevClose).toBe(433);
  });

  test("expired signals leave the board", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.ingest.signals, {
      source: "mt5",
      items: [
        {
          externalId: "old",
          market: "deriv",
          symbol: "R_75",
          side: "buy",
          action: "BUY",
          strategy: "x",
          entry: 1,
          stop: 0.9,
          target1: 1.2,
          confidence: 50,
          holdMinutes: 60,
          holdLabel: "1 hour",
          validFrom: NOW_S - 7200,
          validUntil: NOW_S - 3600,
          currency: "USD",
          analytics: {},
        },
      ],
    });
    expect(await t.mutation(internal.maintenance.expireSignals, {})).toBe(1);
  });
});

describe("http ingest", () => {
  test("rejects a wrong secret and accepts the right one", async () => {
    process.env.INGEST_SECRET = "s".repeat(32);
    const t = convexTest(schema, modules);
    const body = JSON.stringify({ kind: "instruments", items: [{ market: "us", symbol: "AAPL", currency: "USD" }] });
    const bad = await t.fetch("/ingest", { method: "POST", headers: { authorization: "Bearer nope" }, body });
    expect(bad.status).toBe(401);
    const good = await t.fetch("/ingest", {
      method: "POST",
      headers: { authorization: `Bearer ${"s".repeat(32)}`, "content-type": "application/json" },
      body,
    });
    expect(good.status).toBe(200);
    const unknown = await t.fetch("/ingest", {
      method: "POST",
      headers: { authorization: `Bearer ${"s".repeat(32)}` },
      body: JSON.stringify({ kind: "nope" }),
    });
    expect(unknown.status).toBe(400);
    const invalid = await t.fetch("/ingest", {
      method: "POST",
      headers: { authorization: `Bearer ${"s".repeat(32)}` },
      body: JSON.stringify({ kind: "instruments", items: [{ market: "mars", symbol: "X", currency: "USD" }] }),
    });
    expect(invalid.status).toBe(422);
  });
});

describe("calendar query", () => {
  test("returns only resolved signals inside the window", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const mk = (id: string) => ({
      externalId: id, market: "deriv" as const, symbol: "R_75", side: "buy" as const, action: "BUY",
      strategy: "x", entry: 100, stop: 99, target1: 102, confidence: 60, holdMinutes: 60, holdLabel: "1 hour",
      validFrom: NOW_S, validUntil: NOW_S + 3600, currency: "USD", analytics: {},
    });
    await t.mutation(internal.ingest.signals, { source: "mt5", items: [mk("a"), mk("b"), mk("c")] });
    await t.mutation(internal.ingest.outcomes, {
      items: [
        { externalId: "a", status: "won", outcomeR: 2, closedAt: NOW_S - 3600 },
        { externalId: "b", status: "lost", outcomeR: -1, closedAt: NOW_S - 40 * 86400 },
      ],
    });
    const rows = await boss.as.query(api.markets.calendar, {
      market: "all", from: (NOW_S - 86400) * 1000, to: (NOW_S + 86400) * 1000,
    });
    expect(rows).toEqual([expect.objectContaining({ r: 2, market: "deriv", symbol: "R_75" })]);
  });
});
