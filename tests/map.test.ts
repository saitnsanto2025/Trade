/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import { PHASES } from "../lib/cycle/assets";
import { DEFAULTS, phaseOf, type Phase } from "../lib/cycle/engine";
import { LOOKBACK, STAGES, cameFrom, moves } from "../lib/cycle/map";
import { PLAN } from "../lib/cycle/simulate";
import { TIMEFRAMES } from "../lib/format";

const modules = import.meta.glob("../convex/**/*.ts");
const DAY = 86_400_000;
const today = Math.floor(Date.now() / DAY) * DAY;
afterEach(() => vi.unstubAllGlobals());

async function boss(t: ReturnType<typeof convexTest>) {
  const email = "ephraimlichuma.w@gmail.com";
  const id = await t.run(async (ctx) => { const u = await ctx.db.insert("users", { email }); await ensureProfile(ctx, u, { email }); return u; });
  return t.withIdentity({ subject: `${id}|s` });
}

describe("the map says what the signals do", () => {
  test("all eight phases, once each", () => {
    expect(STAGES.map((s) => s.phase).sort()).toEqual(Object.keys(PHASES).sort());
  });

  test("the amounts match the plan", () => {
    for (const s of STAGES) {
      const text = `${s.short} ${PHASES[s.phase].plan}`;
      const sells = PLAN.sell[s.phase];
      if (sells === 1) expect(text).toMatch(/Sell it all.*whole position/);
      else if (sells) expect(text).toContain(`Sell ${sells * 100}% of`);
      else if (PLAN.invest[s.phase]) {
        expect(PHASES[s.phase].plan).toContain(PLAN.reserve[s.phase] === 0.5 ? "half of your cash reserve" : `${PLAN.reserve[s.phase] * 100}% of your cash reserve`);
      } else expect(text).toContain("Buy nothing");
    }
  });

  test("the conditions match the rules", () => {
    // Read each card's own words as a rule, then compare with phaseOf everywhere.
    const fits = (when: string, score: number, up: boolean, since: number) => {
      const recent = since < DEFAULTS.flipDays;
      if (/below its/.test(when) && up) return false;
      if (/above its|Above its/.test(when) && !up) return false;
      if (/Crossed/.test(when) && !recent) return false;
      if (/for longer/.test(when) && recent) return false;
      const n = [...when.matchAll(/score (?:up to |under )?(\d+)(?: to (\d+))?( or less| or more)?/gi)][0];
      const a = Number(n[1]), b = n[2] ? Number(n[2]) : null;
      if (b) return score > a && score < b;
      if (n[3] === " or more") return score >= a;
      return score <= a;
    };
    for (let score = 1; score < 100; score += 2) for (const up of [true, false]) for (const since of [3, 40]) {
      const p = phaseOf(score, up, since, DEFAULTS);
      expect(fits(STAGES.find((s) => s.phase === p)!.when, score, up, since), `${p} ${score} ${up} ${since}`).toBe(true);
    }
  });

  test("every timeframe button has a look-back", () => {
    for (const f of TIMEFRAMES) expect(LOOKBACK[f.key].days).toBeGreaterThan(0);
  });
});

test("where something came from depends on how far back you look", () => {
  const t = Array.from({ length: 500 }, (_, i) => today - (499 - i) * DAY);
  const days = t.map((_, i) => ({ phase: (i < 300 ? "AVOID" : i < 480 ? "SDCA_BUY" : i < 496 ? "LUMP_SUM" : "DCA") as Phase }));
  const m = moves(t, days);
  expect(m.map((x) => x.p)).toEqual(["AVOID", "SDCA_BUY", "LUMP_SUM", "DCA"]);
  const from = (d: number) => cameFrom(m, today, d, "DCA");
  expect([1, 7, 31, 365].map(from)).toEqual([null, "LUMP_SUM", "SDCA_BUY", "AVOID"]);
  expect(cameFrom([], today, 7, "DCA")).toBeNull();
});

describe("timeframes", () => {
  async function stock(t: ReturnType<typeof convexTest>, market: "us" | "nse" | "crypto", symbol: string, every = 1) {
    const n = 500;
    for (let k = 0; k < n; k += 250) {
      await t.mutation(internal.ingest.candles, {
        instrument: { market, symbol, name: symbol, currency: "USD" }, interval: "1d",
        candles: Array.from({ length: 250 }, (_, i) => i + k).filter((i) => (n - 1 - i) % every === 0).map((i) => ({ t: (today - (n - i) * DAY) / 1000, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 10 })),
      });
    }
  }

  test("US, NSE and coins: each button shows its own period", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    for (const [m, s] of [["us", "AAPL"], ["nse", "SCOM"], ["crypto", "BTCUSDT"]] as const) {
      await stock(t, m, s);
      const shown: Record<string, number> = {};
      for (const f of TIMEFRAMES) {
        const r = (await as.query(api.candles.range, { instrumentKey: `${m}:${s}`, timeframe: f.key }))!;
        shown[f.key] = r.candles.length - r.lead;
        expect(r.fallback).toBe(f.key === "4h" || f.key === "1d");
        expect(r.lead).toBeGreaterThanOrEqual(50); // enough for the 50-day average from the first bar
      }
      expect(shown).toEqual({ "4h": 8, "1d": 8, "1w": 8, "1m": 32, "1y": 367 });
    }
  });

  test("a share that rarely trades still fills a week", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await stock(t, "nse", "RARE", 6);
    const r = (await as.query(api.candles.range, { instrumentKey: "nse:RARE", timeframe: "1w" }))!;
    expect(r.candles.length - r.lead).toBe(5);
  });

  const binance = (u: URL) => {
    const step = { "5m": 5, "15m": 15, "1h": 60, "4h": 240 }[u.searchParams.get("interval")!]! * 60_000;
    const n = Number(u.searchParams.get("limit")), last = Math.floor(Date.now() / step) * step;
    return Array.from({ length: n }, (_, i) => [last - (n - 1 - i) * step, "1", "2", "0.5", `${i}`, "1", 0, "9"]);
  };

  test("coins: live candles at the right size, or none when nobody answers", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    vi.stubGlobal("fetch", async (x: string) => new Response(JSON.stringify(binance(new URL(x)))));
    const count: Record<string, number> = {};
    for (const f of ["4h", "1d", "1w", "1m"]) {
      const r = (await as.action(api.candles.live, { instrumentKey: "crypto:BTCUSDT", timeframe: f }))!;
      count[f] = r.candles.length - r.lead;
      expect(r.source).toBe("Binance");
      expect(r.lead).toBeGreaterThanOrEqual(50);
    }
    expect(count).toEqual({ "4h": 48, "1d": 96, "1w": 168, "1m": 186 });
    expect(await as.action(api.candles.live, { instrumentKey: "crypto:BTCUSDT", timeframe: "1y" })).toBeNull();
    expect(await as.action(api.candles.live, { instrumentKey: "us:AAPL", timeframe: "4h" })).toBeNull();
    expect(await t.action(api.candles.live, { instrumentKey: "crypto:BTCUSDT", timeframe: "4h" })).toBeNull(); // not signed in

    vi.stubGlobal("fetch", async (x: string) => {
      const u = new URL(x);
      if (u.host !== "api.exchange.coinbase.com") return new Response("no", { status: 451 });
      const g = Number(u.searchParams.get("granularity")), a = Date.parse(u.searchParams.get("start")!) / 1000, b = Date.parse(u.searchParams.get("end")!) / 1000;
      const rows = [];
      for (let s = Math.floor(b / g) * g; s >= a; s -= g) rows.push([s, 1, 3, 2, 2.5, 4]);
      expect(rows.length).toBeLessThanOrEqual(300); // Coinbase's limit
      return new Response(JSON.stringify(rows));
    });
    for (const f of ["4h", "1d", "1w", "1m"]) {
      const r = (await as.action(api.candles.live, { instrumentKey: "crypto:SOLUSDT", timeframe: f }))!;
      expect(r.source).toBe("Coinbase");
      expect(r.candles.at(-1)).toMatchObject({ o: 2, h: 3, l: 1, c: 2.5, v: 10 });
      expect(r.candles[0].t).toBeLessThan(r.candles[1].t);
    }
    vi.stubGlobal("fetch", async () => new Response("no", { status: 451 }));
    expect(await as.action(api.candles.live, { instrumentKey: "crypto:BTCUSDT", timeframe: "4h" })).toBeNull();
  }, 30_000);
});

test("the map covers every market, and only the one picked", async () => {
  const t = convexTest(schema, modules);
  const as = await boss(t);
  await t.run(async (ctx) => {
    for (const [market, symbol] of [["us", "AAPL"], ["nse", "SCOM"], ["crypto", "BTCUSDT"], ["crypto", "DOGEUSDT"]] as const) {
      await ctx.db.insert("cycle", { key: `${market}:${symbol}`, market, symbol, name: symbol, currency: "USD", phase: "DCA", since: 1, asOf: 2, indicators: [], sources: [], startedAt: 1, updatedAt: 1 });
    }
  });
  const keys = async (market: string) => (await as.query(api.cycle.map, { market }))!.map((x) => x.key);
  expect(await keys("all")).toEqual(["crypto:BTCUSDT", "nse:SCOM", "us:AAPL"]);
  expect(await keys("nse")).toEqual(["nse:SCOM"]);
  expect(await t.query(api.cycle.map, { market: "all" })).toBeNull();
});
