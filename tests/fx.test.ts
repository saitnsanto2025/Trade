/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { DEFAULT_SUPERADMIN, ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import { addNames, convert, countryOf, findMoney, flagOf, fmtAmount, historyUrl, kesPer, mergeRates, parseBackup, parseHistory, parseRates, readAmount } from "../lib/fx";

const modules = import.meta.glob("../convex/**/*.ts");
const NOW = Date.parse("2027-01-04T09:00:00Z");
// Real codes, so the world is as wide as it will be live.
const CODES = Intl.supportedValuesOf("currency").filter((c) => c !== "USD" && c !== "KES");
const reply = (kes = 129.2, date = "2027-01-04", codes = CODES) => [
  ...codes.map((quote, i) => ({ date, base: "USD", quote, rate: i + 1.5 })),
  { date, base: "USD", quote: "KES", rate: kes }, { date, base: "USD", quote: "XAU", rate: 0.0003 },
];
const NAMES = [{ iso_code: "KES", name: "Kenyan Shilling", symbol: "KSh", type: "currency" }, { iso_code: "XAU", name: "Gold", symbol: null, type: "metal" }];

describe("exchange rate arithmetic", () => {
  const kes = { rate: 129.2 }, ugx = { rate: 3640 }, usd = { rate: 1 };
  test("both directions, by hand, and there and back again", () => {
    expect(kesPer(usd, kes)).toBe(129.2);
    expect(convert(100, usd, kes, false)).toBeCloseTo(12_920);
    expect(convert(12_920, usd, kes, true)).toBeCloseTo(100);
    expect(convert(1000, ugx, kes, true)).toBeCloseTo(28_173.37, 2);
    expect(convert(convert(777, ugx, kes, true), ugx, kes, false)).toBeCloseTo(777);
  });
  test("amounts typed and shown", () => {
    expect(["1,250.50", " 7 ", ".5", "5.", "", "abc", "1.2.3", "-4", "1e5"].map(readAmount)).toEqual([1250.5, 7, 0.5, 5, null, null, null, null, null]);
    expect([0, 12_920, 1.005, 0.0354912, 0.00307].map(fmtAmount)).toEqual(["0.00", "12,920.00", "1.01", "0.03549", "0.00307"]);
  });
  test("a reply that isn't whole is refused", () => {
    expect(parseRates(reply())?.find((r) => r.code === "USD")?.rate).toBe(1);
    expect(parseRates(reply().slice(0, 40))).toBeNull();
    expect(parseRates(reply().filter((r) => r.quote !== "KES"))).toBeNull();
    expect(parseRates({ message: "down" })).toBeNull();
    expect(parseRates([...reply(), { date: "2027-01-04", base: "USD", quote: "BAD", rate: 0 }])?.some((r) => r.code === "BAD")).toBe(false);
    expect(parseBackup({ result: "error" })).toBeNull();
  });
  test("newer wins, older never does, missing ones are kept a while", () => {
    const old = addNames(parseRates(reply(129.2))!, NAMES);
    const late = mergeRates(old, parseRates(reply(150, "2027-01-02"))!, NOW);
    expect(late.find((r) => r.code === "KES")?.rate).toBe(129.2);
    const next = mergeRates(old, parseRates(reply(130, "2027-01-05", CODES.filter((c) => c !== "UGX")))!, NOW);
    expect(next.find((r) => r.code === "KES")).toMatchObject({ rate: 130, name: "Kenyan Shilling" });
    expect(next.find((r) => r.code === "XAU")?.type).toBe("metal");
    expect(next.find((r) => r.code === "UGX")?.date).toBe("2027-01-04");
    expect(mergeRates(old, [], NOW + 61 * 86_400_000)).toEqual([]);
  });
  test("history is asked the strong way round and always comes back as shillings", () => {
    expect(historyUrl("UGX", "1m", true, NOW)).toContain("from=2026-12-04&base=KES&quotes=UGX");
    expect(historyUrl("USD", "1y", false, NOW)).toContain("base=USD&quotes=KES");
    expect(parseHistory([{ date: "2027-01-02", rate: 20 }, { date: "2027-01-01", rate: 25 }, { date: "x", rate: 1 }], true)).toEqual([{ date: "2027-01-01", kes: 0.04 }, { date: "2027-01-02", kes: 0.05 }]);
  });
  test("search finds a currency by code, name or country", () => {
    const list = [["USD", "United States Dollar"], ["EUR", "Euro"], ["UGX", "Ugandan Shilling"], ["XOF", "West African CFA Franc"], ["AED", "UAE Dirham"]].map(([code, name]) => ({ code, name }));
    const first = (q: string) => findMoney(list, q)[0]?.code;
    expect([first("uganda"), first("germany"), first("senegal"), first("dubai"), first("usd"), first("zzz")]).toEqual(["UGX", "EUR", "XOF", "AED", "USD", undefined]);
    expect([flagOf("KES"), flagOf("EUR"), flagOf("XAF")]).toEqual(["🇰🇪", "🇪🇺", null]);
    expect(countryOf("GBP")).toBe("United Kingdom");
  });
});

describe("rates on the platform", () => {
  let main: () => Response, backup: () => Response, calls: string[];
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    calls = [];
    main = () => Response.json(reply());
    backup = () => Response.json({ result: "success", base_code: "USD", time_last_update_unix: NOW / 1000, rates: { USD: 1, ...Object.fromEntries(reply(131).map((r) => [r.quote, r.rate])) } });
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      if (url.includes("er-api")) return backup();
      if (url.includes("currencies")) return Response.json(NAMES);
      if (url.includes("from=")) return Response.json([{ date: "2027-01-01", base: "USD", quote: "KES", rate: 129 }]);
      return main();
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function people() {
    const t = convexTest(schema, modules);
    const make = async (email: string, role?: "admin") => {
      const id = await t.run(async (ctx) => {
        const u = await ctx.db.insert("users", { email });
        const p = await ensureProfile(ctx, u, { email });
        if (role) await ctx.db.patch(p, { status: "approved", role });
        return u;
      });
      return t.withIdentity({ subject: `${id}|s` });
    };
    return { t, boss: await make(DEFAULT_SUPERADMIN), admin: await make("a@x.co", "admin") };
  }

  test("only the super admin can see rates, ask for them or read history", async () => {
    const { t, admin, boss } = await people();
    for (const who of [t, admin]) {
      await expect(who.query(api.fx.rates, {})).rejects.toThrow();
      await expect(who.action(api.fx.checkNow, {})).rejects.toThrow();
      await expect(who.action(api.fx.history, { code: "USD", range: "1m", weak: false })).rejects.toThrow();
    }
    expect(calls).toEqual([]);
    expect(await boss.query(api.fx.rates, {})).toBeNull();
    expect(await boss.action(api.fx.history, { code: "USD", range: "1m", weak: false })).toEqual([{ date: "2027-01-01", kes: 129 }]);
    expect(await boss.action(api.fx.history, { code: "U&x", range: "1m", weak: false })).toBeNull();
  });

  test("a new rate reaches the page, and metals aren't listed as money", async () => {
    const { t, boss } = await people();
    await t.action(internal.fx.refresh, {});
    const first = (await boss.query(api.fx.rates, {}))!;
    expect(first.list.length).toBe(CODES.length + 2);
    expect(first.list.some((m) => m.code === "XAU")).toBe(false);
    expect(first.list.every((m) => m.name)).toBe(true);
    vi.setSystemTime(NOW + 15 * 60_000);
    await t.action(internal.fx.refresh, {});
    expect(await boss.query(api.fx.rates, {})).toMatchObject({ changedAt: first.changedAt, checkedAt: NOW + 15 * 60_000 });
    main = () => Response.json(reply(130.5));
    vi.setSystemTime(NOW + 30 * 60_000);
    await t.action(internal.fx.refresh, {});
    const last = (await boss.query(api.fx.rates, {}))!;
    expect(last.changedAt).toBeGreaterThanOrEqual(NOW + 30 * 60_000);
    expect(last.list.find((m) => m.code === "KES")?.rate).toBe(130.5);
  });

  test("the backup steps in after an hour without the main source, and both down keeps the last rates", async () => {
    const { t, boss } = await people();
    await t.action(internal.fx.refresh, {});
    main = () => new Response("no", { status: 503 });
    vi.setSystemTime(NOW + 30 * 60_000);
    expect(await boss.action(api.fx.checkNow, {})).toBe(false);
    expect(calls.some((u) => u.includes("er-api"))).toBe(false);
    vi.setSystemTime(NOW + 61 * 60_000);
    expect(await boss.action(api.fx.checkNow, {})).toBe(true);
    expect(await boss.query(api.fx.rates, {})).toMatchObject({ backup: true });
    backup = () => new Response("no", { status: 500 });
    vi.setSystemTime(NOW + 200 * 60_000);
    expect(await boss.action(api.fx.checkNow, {})).toBe(false);
    expect((await boss.query(api.fx.rates, {}))?.list.find((m) => m.code === "KES")?.rate).toBe(131);
  });
});
