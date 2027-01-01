/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import { analyse, DEFAULTS, phaseOf, RULES_VERSION, type Series } from "../lib/cycle/engine";
import { peak, ratios } from "../lib/cycle/ratios";
import { votes } from "../lib/cycle/trend";
import { PHASES } from "../lib/cycle/assets";
import { highLine, stockSnapshot, toSignal } from "../lib/cycle/signal";
import { fillNote, typicalTurnover } from "../lib/cycle/liquidity";
import luck from "../lib/cycle/luck.json";
import { PLAN, simulate } from "../lib/cycle/simulate";
import { btcIssuance, carry } from "../lib/cycle/sources";

const modules = import.meta.glob("../convex/**/*.ts");
const DAY = 86_400_000;
const today = Math.floor(Date.now() / DAY) * DAY;

/** A repeatable random walk with a long cycle in it. */
function walk(n: number, seed: number, end = today - DAY): Series {
  let x = seed, p = 100;
  const t: number[] = [], close: number[] = [], volume: number[] = [];
  for (let i = 0; i < n; i++) {
    x = (x * 16807) % 2147483647;
    p *= Math.exp(0.004 * Math.sin((i / 1400) * 2 * Math.PI) + 0.03 * (x / 2147483647 - 0.5));
    t.push(end - (n - 1 - i) * DAY); close.push(p); volume.push(1e6 + x / 1000);
  }
  return { t, close, volume };
}

async function boss(t: ReturnType<typeof convexTest>) {
  const email = "ephraimlichuma.w@gmail.com";
  const id = await t.run(async (ctx) => { const u = await ctx.db.insert("users", { email }); await ensureProfile(ctx, u, { email }); return u; });
  return t.withIdentity({ subject: `${id}|s` });
}

/** Stands in for Binance, Coin Metrics and blockchain.com, in their documented formats. */
function fakeFeeds(opts: { binance?: boolean; chainUntil?: number; dead?: string; mood?: boolean } = {}) {
  const hits: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const u = new URL(input);
    hits.push(u.host);
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    const no = () => new Response("no", { status: 451 });
    if (u.host === "data-api.binance.vision") {
      const sym = u.searchParams.get("symbol")!;
      if (opts.binance === false || sym === opts.dead) return no();
      const s = walk(2500, sym.length * 7919 + sym.charCodeAt(0));
      const from = Number(u.searchParams.get("startTime"));
      const rows = s.t.flatMap((d, i) => (d >= from ? [[d, `${s.close[i]}`, `${s.close[i] * 1.01}`, `${s.close[i] * 0.99}`, `${s.close[i]}`, "1", d + DAY - 1, `${s.volume![i]}`]] : []));
      // Today's unfinished candle, wildly off: it must not affect the signal.
      if (from <= today) rows.push([today, "1", "1", "1", "1", "1", today + DAY - 1, "1"]);
      return ok(rows.slice(0, 1000));
    }
    if (u.host === "api.exchange.coinbase.com") {
      if (u.pathname.includes(opts.dead?.replace("USDT", "") ?? "~")) return no();
      const s = walk(2500, 4242);
      const a = Date.parse(u.searchParams.get("start")!), b = Date.parse(u.searchParams.get("end")!);
      return ok(s.t.flatMap((d, i) => (d >= a && d <= b ? [[d / 1000, s.close[i], s.close[i], s.close[i], s.close[i], 5]] : [])).reverse());
    }
    if (u.host === "community-api.coinmetrics.io") {
      const until = opts.chainUntil ?? today - DAY;
      const s = walk(2500, 99);
      return ok({ data: s.t.flatMap((d, i) => (d <= until ? [{ asset: "x", time: new Date(d).toISOString(), PriceUSD: `${s.close[i]}`, CapMVRVCur: `${1 + s.close[i] / 200}`, CapMrktCurUSD: `${s.close[i] * 1e7}`, IssTotUSD: "1000", AdrActCnt: `${9e5 + i}` }] : [])) });
    }
    if (u.host === "api.blockchain.info") return ok({ status: "ok", values: Array.from({ length: 700 }, (_, i) => ({ x: (today - (700 - i) * DAY) / 1000, y: 1.5 + i / 1000 })) });
    if (u.host === "api.alternative.me") return opts.mood === false ? no() : ok({ name: "Fear and Greed Index", data: [{ value: "28", value_classification: "Fear", timestamp: `${today / 1000}`, time_until_update: "3600" }], metadata: { error: null } });
    throw new Error(`Unexpected host ${u.host}`);
  });
  return hits;
}
afterEach(() => vi.unstubAllGlobals());

describe("engine", () => {
  test("never looks ahead: cutting off the future leaves every past day unchanged", () => {
    const s = walk(2200, 12345);
    const full = analyse(s, { bitcoin: true }).days;
    const k = 1700;
    const cut = analyse({ t: s.t.slice(0, k), close: s.close.slice(0, k), volume: s.volume!.slice(0, k) }, { bitcoin: true }).days;
    expect(cut).toEqual(full.slice(0, k));
  });

  test("scoring only recent days gives the same answer as scoring them all", () => {
    const s = walk(2600, 777);
    expect(analyse(s, { tail: 300 }).days.at(-1)).toEqual(analyse(s).days.at(-1));
  });

  test("phases follow the cycle chart", () => {
    const p = (score: number, up: boolean, since = 99) => phaseOf(score, up, since, DEFAULTS);
    expect(p(10, false)).toBe("SDCA_BUY");
    expect(p(20, true, 3)).toBe("LUMP_SUM");
    expect(p(30, true)).toBe("DCA");
    expect(p(50, true)).toBe("DCA_MANAGE");
    expect(p(70, true)).toBe("DCA_SMALLCAPS");
    expect(p(90, true)).toBe("SDCA_SELL");
    expect(p(60, false, 3)).toBe("CUT");
    expect(p(60, false)).toBe("AVOID");
  });

  test("NUPL counts three times, everything else once", () => {
    const s = walk(1500, 4321);
    s.mvrv = s.close.map((c, i) => 1 + Math.abs(Math.sin(i / 90)) + c / 1e6);
    const d = analyse(s).days.at(-1)!;
    const { nupl, ...rest } = d.ranks;
    const others = Object.values(rest).filter((x): x is number => x != null);
    expect(nupl).not.toBeNull();
    expect(d.score).toBeCloseTo((3 * nupl! + others.reduce((a, b) => a + b, 0)) / (3 + others.length), 9);
    // Stocks and Solana have no NUPL, so their score is still a plain average.
    const p = analyse(walk(1500, 4321)).days.at(-1)!;
    const v = Object.values(p.ranks).filter((x): x is number => x != null);
    expect(p.score).toBeCloseTo(v.reduce((a, b) => a + b, 0) / v.length, 9);
  });

  test("trend votes: known answers, and no looking ahead", () => {
    const rise = Array.from({ length: 200 }, (_, i) => 1.01 ** i);
    expect(votes(rise).at(-1)).toEqual([1, 1, 1, 1, 1]);
    expect(votes(rise.map((x) => 1 / x)).at(-1)!.filter((_, i) => i !== 3)).toEqual([-1, -1, -1, -1]); // MACD can turn while a fall slows
    expect(votes(rise)[99]).toBeNull();
    const c = walk(400, 31).close;
    expect(votes(c.slice(0, 300))).toEqual(votes(c).slice(0, 300));
  });

  test("return for risk: known answers, and no comparison over unequal periods", () => {
    const r = ratios([100, 110, 99, 108.9, 98.01], 4)!; // +10%, -10%, +10%, -10%
    expect(r.omega).toBeCloseTo(1, 9);
    expect(r.sharpe).toBeCloseTo(0, 9);
    expect(r.omegaTrim).toBe(0); // both gains are among the ten best days
    expect(ratios([1, 2, 3], 4)).toBeUndefined();
    const top = peak([1, 2, 3], [5, 10, 8])!;
    expect(top).toEqual({ price: 10, t: 2 });
    expect(highLine(8, top)).toContain("20% below its highest daily close");
    expect(highLine(10, top)).toContain("At or within 1%");
  });

  test("orders fill the day after the signal, with costs", () => {
    const days = Array.from({ length: 10 }, () => ({ phase: null as never }));
    (days[6] as { phase: string }).phase = "SDCA_BUY"; // only day 6's signal can reach the day-7 order
    const r = simulate([1, 1, 1, 1, 1, 1, 1, 2, 2, 2], days, 0, 9, PLAN, 0.01);
    expect(r.trades).toBe(1);
    expect(r.value).toBeCloseTo(200 - (100 + 10) * 0.01, 6);
  });

  test("late on-chain data is carried three days, then dropped", () => {
    expect(carry([1, null, null, null, null])).toEqual([1, 1, 1, 1, null]);
    expect(btcIssuance(Date.UTC(2026, 0, 1))).toBe(450);
  });
});

describe("live crypto refresh", () => {
  test("publishes exactly the four coins and retires every other crypto signal", async () => {
    fakeFeeds();
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("instruments", { key: "crypto:DOGEUSDT", market: "crypto", symbol: "DOGEUSDT", name: "DOGE", currency: "USDT", updatedAt: 1 });
      await ctx.db.insert("signals", {
        externalId: "old", source: "stock-ai", instrumentKey: "crypto:DOGEUSDT", market: "crypto", symbol: "DOGEUSDT", side: "buy", action: "BUY", strategy: "Swing 20d",
        entry: 1, confidence: 90, horizon: "1m", holdLabel: "20 days", validFrom: 1, validUntil: Date.now() + DAY, currency: "USDT", analytics: {}, status: "active", createdAt: 1, updatedAt: 1,
      });
    });
    expect(await t.action(internal.cycle.refreshCrypto, {})).toEqual({ ok: ["BTCUSDT", "ETHUSDT", "SOLUSDT", "AAVEUSDT"], failed: [] });
    const board = await as.query(api.signals.board, { market: "crypto", horizon: "all" });
    expect(board!.map((s) => s.symbol).sort()).toEqual(["AAVEUSDT", "BTCUSDT", "ETHUSDT", "SOLUSDT"]);
    expect(board!.every((s) => s.analytics.plan && s.entry > 1)).toBe(true); // entry 1 would be today's unfinished candle
    expect((await as.query(api.candles.instruments, { market: "crypto" }))!.length).toBe(4);
    const view = await as.query(api.cycle.crypto, {});
    expect(view!.coins[0].indicators.filter((i) => i.rank != null)).toHaveLength(9);
    expect(view!.coins[0].sources).toEqual(["Binance", "Coin Metrics"]);
    expect(view!.coins[2].indicators.map((i) => i.key).sort()).toEqual(["dayshigher", "mayer", "sthmvrv", "vwap"]);
    expect(view!.coins[0].history!.length).toBe(365);
    expect(view!.coins.every((c) => c.votes?.length === 5 && c.votes[0] === (c.up ? 1 : -1))).toBe(true); // first vote is the signal's own trend
    expect(view!.coins.every((c) => c.ratios?.days === 1460 && c.peak!.price >= c.price!)).toBe(true);
    const why = (sym: string) => board!.find((s) => s.symbol === sym)!.analytics.reasons!.join("\n");
    expect(why("BTCUSDT")).toContain("Unrealised profit (NUPL)");
    expect(why("SOLUSDT")).not.toContain("NUPL");
    expect(why("SOLUSDT")).toContain("highest daily close");
    // A second run updates rather than duplicating.
    await t.action(internal.cycle.refreshCrypto, {});
    expect((await as.query(api.signals.board, { market: "crypto", horizon: "all" }))!).toHaveLength(4);
    const crypto = (await as.query(api.markets.overview, {}))!.find((m) => m.market === "crypto")!;
    expect(crypto.readiness.decision).toBe("continue");
  }, 60_000);

  test("falls back to Coinbase and blockchain.com", async () => {
    fakeFeeds({ binance: false, chainUntil: today - 100 * DAY });
    const t = convexTest(schema, modules);
    const as = await boss(t);
    expect((await t.action(internal.cycle.refreshCrypto, {})).failed).toEqual([]);
    const btc = (await as.query(api.cycle.crypto, {}))!.coins[0];
    expect(btc.sources).toEqual(["Coinbase", "Coin Metrics", "blockchain.com"]);
    expect(btc.indicators.find((i) => i.key === "mvrvz")!.rank).toBeDefined();
  }, 60_000);

  test("losing on-chain data holds the last full reading, then says it is missing", async () => {
    fakeFeeds();
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await t.action(internal.cycle.refreshCrypto, {});
    fakeFeeds({ chainUntil: 0 });
    expect((await t.action(internal.cycle.refreshCrypto, {})).failed).toEqual(["BTCUSDT", "ETHUSDT", "AAVEUSDT"]); // Bitcoin's second source has only part of it
    const get = async () => (await as.query(api.cycle.crypto, {}))!.coins[1];
    expect((await get()).problem).toContain("on-chain data is missing");
    await t.run(async (ctx) => { for (const c of await ctx.db.query("cycle").collect()) await ctx.db.patch(c._id, { asOf: today - 6 * DAY }); });
    expect((await t.action(internal.cycle.refreshCrypto, {})).failed).toEqual([]);
    expect((await get()).note).toContain("Some on-chain data is missing");
  }, 60_000);

  test("one coin failing keeps its last reading and leaves the others alone", async () => {
    fakeFeeds();
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await t.action(internal.cycle.refreshCrypto, {});
    fakeFeeds({ dead: "SOLUSDT" });
    expect((await t.action(internal.cycle.refreshCrypto, {})).failed).toEqual(["SOLUSDT"]);
    const sol = (await as.query(api.cycle.crypto, {}))!.coins.find((c) => c.symbol === "SOLUSDT")!;
    expect(sol.phase).toBeDefined();
    expect(sol.problem).toContain("Couldn't refresh");
    expect((await as.query(api.signals.board, { market: "crypto", horizon: "all" }))!).toHaveLength(4);
  }, 60_000);
});

describe("US and NSE", () => {
  test("a stock that stopped trading isn't blamed on the job, and a data file isn't a stock", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await send(t, "nse", "SCOM", walk(400, 5));
    await send(t, "nse", "KUKZ", walk(400, 6, today - 150 * DAY));
    await t.run(async (ctx) => { await ctx.db.insert("instruments", { key: "nse:nse_phase3_research", market: "nse", symbol: "nse_phase3_research", name: "x", currency: "KES", updatedAt: 1 }); });
    await t.action(internal.cycle.refreshStocks, {});
    const board = (await as.query(api.signals.board, { market: "nse", horizon: "all" }))!;
    expect(board.map((s) => s.symbol).sort()).toEqual(["KUKZ", "SCOM"]);
    expect(board.find((s) => s.symbol === "KUKZ")!.analytics.reasons![0]).toContain("may be suspended or rarely traded");
    expect((await as.query(api.cycle.evidence, { market: "nse" }))!.total).toBe(2);
  });

  test("a troubled company never gets a buy signal, however cheap it looks", () => {
    const at = (symbol: string, seed: number, market: "nse" | "us" = "nse") => stockSnapshot({ market, symbol, currency: "KES" }, walk(500, seed), Date.now());
    const sides = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const plain = at("SCOM", seed);
      if (!plain.phase) continue;
      const side = PHASES[plain.phase].side;
      sides.add(side);
      const umeme = at("UMME", seed);
      expect(at("UMME", seed, "us").phase).toBe(plain.phase); // only the Nairobi listing is meant
      if (side === "buy") {
        expect(umeme.phase).toBeNull();
        expect(umeme.problem).toMatch(/no operating business.*held back/);
        expect(toSignal(umeme, Date.now())).toMatchObject({ side: "neutral", action: "WAIT", confidence: 0 });
      } else {
        expect(umeme).toMatchObject({ phase: plain.phase, cutSince: plain.cutSince }); // someone who holds it still hears "sell"
        expect(toSignal(umeme, Date.now())!.analytics.reasons[0]).toMatch(/no operating business/);
      }
      expect(at("TCL", seed)).toMatchObject({ phase: null, problem: expect.stringMatching(/can't buy or sell it/) });
    }
    expect([...sides].sort()).toEqual(["buy", "sell"]);
  });

  test("a buy signal already showing is withdrawn at the next run, without waiting for a new price", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    let seed = 1;
    while (stockSnapshot({ market: "nse", symbol: "SCOM", currency: "KES" }, walk(500, seed), Date.now()).phase !== "DCA_MANAGE") seed++;
    await send(t, "nse", "UMME", walk(500, seed));
    await t.run(async (ctx) => {
      const later = Date.now() + 1000;
      await ctx.db.insert("cycle", { key: "nse:UMME", market: "nse", symbol: "UMME", name: "Umeme", currency: "KES", phase: "DCA_MANAGE", since: 1, price: 6, asOf: today, indicators: [], sources: [], startedAt: 1, rules: RULES_VERSION, updatedAt: later });
    });
    expect(await t.action(internal.cycle.refreshStocks, {})).toBe(1);
    const [s] = (await as.query(api.signals.board, { market: "nse", horizon: "all" }))!;
    expect(s).toMatchObject({ symbol: "UMME", action: "WAIT" });
    await t.run(async (ctx) => { const r = (await ctx.db.query("cycle").collect())[0]; await ctx.db.patch(r._id, { updatedAt: Date.now() + 1000 }); });
    expect(await t.action(internal.cycle.refreshStocks, {})).toBe(0); // done once, not every hour
  });

  test("a share split is not read as a bargain", () => {
    const s = walk(500, 5);
    s.close = s.close.map((c, i) => (i >= 480 ? c / 10 : c));
    const x = stockSnapshot({ market: "us", symbol: "NFLX", currency: "USD" }, s, Date.now());
    expect(x.phase).toBeNull();
    expect(x.problem).toContain("Only 20 days of prices since a split-sized jump");
  });

  async function send(t: ReturnType<typeof convexTest>, market: "us" | "nse", symbol: string, s: Series) {
    for (let i = 0; i < s.t.length; i += 500) {
      await t.mutation(internal.ingest.candles, {
        instrument: { market, symbol, currency: market === "us" ? "USD" : "KES" }, interval: "1d",
        candles: s.t.slice(i, i + 500).map((d, j) => ({ t: d / 1000, o: s.close[i + j], h: s.close[i + j], l: s.close[i + j], c: s.close[i + j], v: 1000 })),
      });
    }
  }
  test("every stock gets a row: a signal, or the reason there is none", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    await send(t, "nse", "SCOM", walk(400, 5));
    await send(t, "nse", "EABL", walk(400, 6));
    await send(t, "nse", "FMLY", walk(50, 7));
    await send(t, "us", "AAPL", walk(400, 8));
    await send(t, "us", "MSFT", walk(400, 9, today - 20 * DAY));
    await send(t, "us", "GE", walk(900, 10));
    expect(await t.action(internal.cycle.refreshStocks, {})).toBe(6);
    // Enough history: the stock is backtested on its own prices, and its ticket says so.
    const ev = (await as.query(api.cycle.evidence, { market: "us" }))!;
    expect(ev).toMatchObject({ total: 3, withSignal: 2 });
    expect(ev.tested.map((x) => x.symbol)).toEqual(["GE"]);
    expect((await as.query(api.signals.board, { market: "us", horizon: "all" }))!.find((x) => x.symbol === "GE")!.analytics.reasons!.at(-1)).toContain("Backtest on this stock since");
    const nse = (await as.query(api.signals.board, { market: "nse", horizon: "all" }))!;
    expect(nse.map((s) => s.symbol).sort()).toEqual(["EABL", "FMLY", "SCOM"]);
    expect(nse.find((s) => s.symbol === "SCOM")!.action).not.toBe("WAIT");
    expect(nse.find((s) => s.symbol === "FMLY")!.analytics.reasons![0]).toContain("Only 50 days");
    const us = (await as.query(api.signals.board, { market: "us", horizon: "all" }))!;
    expect(us.find((s) => s.symbol === "MSFT")).toMatchObject({ action: "WAIT", side: "neutral" });
    expect(us.find((s) => s.symbol === "MSFT")!.analytics.reasons![0]).toContain("No new price since");
    // If the whole market is old, it is the job.
    expect(stockSnapshot({ market: "us", symbol: "X", currency: "USD" }, walk(400, 9, today - 20 * DAY), Date.now(), today - 20 * DAY).problem).toContain("Prices stopped on");

    // Nothing new has arrived, so nothing is recalculated.
    expect(await t.action(internal.cycle.refreshStocks, {})).toBe(0);
    expect((await as.query(api.signals.board, { market: "us", horizon: "all" }))!).toHaveLength(3);
    const touch = () => t.run(async (ctx) => { for (const i of await ctx.db.query("instruments").collect()) await ctx.db.patch(i._id, { updatedAt: Date.now() + 1000 }); });
    await touch();

    // Prices resume, stop, then resume: the same phase comes back, not a dead row.
    const before = us.find((s) => s.symbol === "AAPL")!;
    await t.run(async (ctx) => { await ctx.db.patch(before.id, { status: "expired" }); });
    await t.action(internal.cycle.refreshStocks, {});
    expect((await as.query(api.signals.board, { market: "us", horizon: "all" }))!.some((s) => s.symbol === "AAPL")).toBe(true);
  });
});

test("readings are private, checked and removable", async () => {
  const t = convexTest(schema, modules);
  const as = await boss(t);
  await as.mutation(api.cycle.saveReading, { key: "rhodl", label: "High Value" });
  expect((await as.query(api.cycle.crypto, {}))!.readings).toMatchObject([{ key: "rhodl", label: "High Value" }]);
  await expect(as.mutation(api.cycle.saveReading, { key: "rhodl", label: "Moon" })).rejects.toThrow();
  await as.mutation(api.cycle.saveReading, { key: "rhodl", label: "" });
  expect((await as.query(api.cycle.crypto, {}))!.readings).toHaveLength(0);
  expect(await t.query(api.cycle.crypto, {})).toBeNull();
});

describe("ideas from open-source projects", () => {
  test("the published luck test belongs to the current rules", () => {
    expect(luck.rules).toBe(RULES_VERSION); // rerun scripts/luck.mjs after a rule change
  });

  test("typical trading: quiet days count, unreported days don't", () => {
    const day = (v?: number) => ({ c: 10, v });
    expect(typicalTurnover(Array.from({ length: 20 }, () => day(100)))).toBe(1000);
    expect(typicalTurnover([...Array.from({ length: 12 }, () => day(0)), ...Array.from({ length: 8 }, () => day(500))])).toBe(0);
    expect(typicalTurnover(Array.from({ length: 20 }, (_, i) => day(i < 11 ? undefined : 5)))).toBeUndefined();
  });

  test("warns only when an order is large for the share", () => {
    expect(fillNote(1_000, 10_000, "KES")).toBeNull();
    expect(fillNote(1_000, undefined, "KES")).toBeNull();
    expect(fillNote(0, 0, "KES")).toBeNull();
    expect(fillNote(5_000, 10_000, "KES")).toContain("50% of what trades on a typical day (KES 10,000). Use limit orders and spread it over about 5 trading days");
    expect(fillNote(25_000, 10_000, "KES")).toContain("2.5 times what trades");
    expect(fillNote(500, 0, "KES")).toContain("nobody traded");
  });

  test("market mood is stored and shown, and its failure never stops the signals", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    fakeFeeds({ mood: false });
    expect((await t.action(internal.cycle.refreshCrypto, {})).ok).toHaveLength(4);
    expect((await as.query(api.cycle.crypto, {}))!.mood).toBeNull();
    const before = (await as.query(api.cycle.crypto, {}))!.coins.map((c) => [c.symbol, c.phase, c.score]);
    fakeFeeds();
    await t.action(internal.cycle.refreshCrypto, {});
    const after = (await as.query(api.cycle.crypto, {}))!;
    expect(after.mood).toEqual({ value: 28, label: "Fear", t: today });
    expect(after.coins.map((c) => [c.symbol, c.phase, c.score])).toEqual(before);
  }, 30_000);

  test("a thin NSE share's typical trading reaches the signal and the plan", async () => {
    const t = convexTest(schema, modules);
    const as = await boss(t);
    const s = walk(400, 31337);
    await t.run(async (ctx) => {
      await ctx.db.insert("instruments", { key: "nse:SCOM", market: "nse", symbol: "SCOM", name: "Safaricom", currency: "KES", lastPrice: s.close.at(-1), lastTime: s.t.at(-1), updatedAt: Date.now() });
      for (let i = 0; i < s.t.length; i++) await ctx.db.insert("candles", { instrumentKey: "nse:SCOM", interval: "1d", t: s.t[i], o: s.close[i], h: s.close[i], l: s.close[i], c: s.close[i], v: 3 });
    });
    await t.action(internal.cycle.refreshStocks, {});
    const sig = (await as.query(api.signals.board, { market: "nse", horizon: "all" }))!.find((x) => x.symbol === "SCOM")!;
    expect(sig.analytics.reasons!.join(" ")).toContain("trades on a typical day");
    await as.mutation(api.plans.save, { key: "nse:SCOM", weekly: 5000 });
    const [plan] = (await as.query(api.plans.mine, { now: Date.now() }))!;
    expect(plan.turnover).toBeGreaterThan(0);
    expect(fillNote(5000, plan.turnover, "KES")).not.toBeNull();
  });
});
