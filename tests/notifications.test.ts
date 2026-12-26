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
  return { userId, as: t.withIdentity({ subject: `${userId}|s` }) };
}

const sig = (id: string, over: Record<string, unknown> = {}) => ({
  externalId: id,
  market: "nse" as const,
  symbol: "SOLUSDT",
  side: "buy" as const,
  action: "BUY",
  strategy: "Swing 20d",
  entry: 180,
  stop: 165,
  target1: 210,
  confidence: 80,
  holdMinutes: 20 * 1440,
  holdLabel: "20 days",
  validFrom: NOW_S,
  validUntil: NOW_S + 20 * 86400,
  currency: "USDT",
  analytics: {},
  ...over,
});

describe("alerts", () => {
  test("new signals reach followers of that market only; an old confidence floor hides nothing", async () => {
    const t = convexTest(schema, modules);
    const deriv = { market: "deriv" as const };
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const pending = await user(t, "waiting@example.com");
    await boss.as.mutation(api.notifications.savePrefs, {
      markets: ["deriv"], newSignals: true, outcomes: true, validation: true, minConfidence: 70,
    });

    await t.mutation(internal.ingest.signals, {
      source: "stock-ai",
      items: [
        sig("a", deriv),
        sig("b", { ...deriv, symbol: "ETHUSDT", confidence: 55 }), // below the floor saved before the slider was removed
        sig("c", { symbol: "BAT" }), // not followed
        sig("d", { ...deriv, symbol: "DOGEUSDT", side: "sell", action: "AVOID" }), // not actionable
      ],
    });
    const inbox = await boss.as.query(api.notifications.inbox, {});
    expect(inbox!.unread).toBe(2);
    const first = inbox!.items.find((x) => x.title.includes("SOL"))!;
    expect(first).toMatchObject({ kind: "signal", market: "deriv", tone: "buy", title: "Buy SOLUSDT, Deriv" });
    expect(first.body).toBe(
      "Entry 180.00\nStop loss 165.00\nTake profit 210.00\nHold 20 days.\nPaper trade: not validated yet.",
    );
    // Pending users get nothing.
    expect(await pending.as.query(api.notifications.inbox, {})).toBeNull();

    // Re-sending the same signal doesn't alert again.
    await t.mutation(internal.ingest.signals, { source: "stock-ai", items: [sig("a", deriv)] });
    expect((await boss.as.query(api.notifications.inbox, {}))!.items).toHaveLength(2);
  });

  test("NSE, US and Deriv scores failed their tests, so they are never shown, never filters and never sorts", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    await boss.as.mutation(api.notifications.savePrefs, { markets: ["nse", "us", "deriv"], newSignals: true, outcomes: true, validation: true, minConfidence: 70 });
    await t.mutation(internal.ingest.signals, {
      source: "stock-ai",
      items: [
        sig("n", { symbol: "BAT", confidence: 12, confidenceNote: "old note", analytics: { score: 0.12, reasons: ["ranked #1 of 3; score 0.120 above the model's typical 0.050"] } }),
        sig("u", { market: "us", symbol: "NVDA", confidence: 64, analytics: { score: 0.64, reasons: ["bullish prob 64%, SPY regime positive"] } }),
        sig("r", { market: "deriv", symbol: "R_75", confidence: 80 }),
      ],
    });
    const note = (await boss.as.query(api.notifications.inbox, {}))!.items.find((x) => x.market === "nse")!;
    expect(note.body).toContain("Hold 20 days.");
    expect(note.body).not.toMatch(/confidence/i);

    const board = (await boss.as.query(api.signals.board, { market: "all", horizon: "all" }))!;
    const nse = board.find((x) => x.symbol === "BAT")!;
    expect(nse).toMatchObject({ scoreFailed: true, confidence: 0, action: "BUY", entry: 180, stop: 165 });
    expect(nse.confidenceNote).toContain("wasn't reliable enough");
    expect(nse.analytics.score).toBeUndefined();
    expect(nse.analytics.reasons).toEqual(["ranked #1 of 3; scored above the model's usual level"]);
    const us = board.find((x) => x.symbol === "NVDA")!;
    expect(us).toMatchObject({ scoreFailed: true, confidence: 0, action: "BUY" });
    expect(us.analytics.reasons).toEqual(["passed the model's buy level, SPY regime positive"]);
    expect(board.find((x) => x.symbol === "R_75")).toMatchObject({ scoreFailed: true, confidence: 0, entry: 180, stop: 165 });
    const markets = (await boss.as.query(api.markets.overview, {}))!;
    expect(markets.find((m) => m.market === "nse")!.avgConfidence).toBeNull();
    expect(markets.find((m) => m.market === "us")!.avgConfidence).toBeNull();
    expect(markets.find((m) => m.market === "deriv")!.avgConfidence).toBeNull();
  });

  test("every signal in a batch gets its own alert with entry, stop loss and take profit", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const names = Array.from({ length: 12 }, (_, i) => `P${i}`);
    await t.mutation(internal.ingest.signals, {
      source: "stock-ai",
      items: [
        ...names.map((x, i) => sig(x, { symbol: `${x}USDT`, confidence: 60 + i, target2: 230 })),
        sig("exit", { market: "us", symbol: "NVDA", side: "sell", action: "EXIT", stop: undefined, target1: undefined, entry: 103, currency: "USD" }),
      ],
    });
    const items = (await boss.as.query(api.notifications.inbox, {}))!.items;
    const nse = items.filter((i) => i.market === "nse");
    // 10 individual alerts (highest confidence first) and one for the rest.
    expect(nse.filter((i) => i.signalId)).toHaveLength(10);
    expect(nse.find((i) => !i.signalId)!.title).toBe("2 more NSE Kenya signals");
    for (const a of nse.filter((i) => i.signalId)) {
      expect(a.body).toMatch(/^Entry 180\.00\nStop loss 165\.00\nTake profit 210\.00\nTake profit 2 230\.00\n/);
    }
    const exit = items.find((i) => i.market === "us")!;
    expect(exit).toMatchObject({ title: "Sell to exit NVDA, US stocks", tone: "sell" });
    expect(exit.body.startsWith("Exit at 103.00\n")).toBe(true);
  });

  test("DCA phases never alert as they flip; the Monday plan message covers them", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    for (const [id, action] of [["p1", "BUY"], ["p2", "SELL"], ["p3", "BUY"]]) {
      await t.mutation(internal.ingest.signals, {
        source: "cycle", snapshotMarkets: ["nse"],
        items: [sig(id, { action, strategy: "DCA cycle", stop: undefined, target1: undefined, analytics: { phase: "DCA", plan: "Invest weekly" } })] as never,
      });
    }
    expect((await boss.as.query(api.notifications.inbox, {}))!.items).toHaveLength(0);
  });

  test("results and validation changes, and marking read", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    await boss.as.mutation(api.notifications.savePrefs, {
      markets: ["deriv", "crypto"], newSignals: false, outcomes: true, validation: true, minConfidence: 0,
    });
    await t.mutation(internal.ingest.signals, {
      source: "mt5",
      items: [sig("m1", { market: "deriv", symbol: "R_75", side: "sell", action: "SELL", entry: 100, stop: 101, target1: 98, currency: "USD" })],
    });
    expect((await boss.as.query(api.notifications.inbox, {}))!.items).toHaveLength(0); // new signals off

    await t.mutation(internal.ingest.outcomes, { items: [{ externalId: "m1", status: "won", outcomePrice: 98, outcomeR: 2, closedAt: NOW_S }] });
    await t.mutation(internal.ingest.outcomes, { items: [{ externalId: "m1", status: "won", outcomePrice: 98, outcomeR: 2, closedAt: NOW_S }] });
    const readiness = (decision: "continue" | "pass") => ({
      items: [{ market: "crypto" as const, stage: "x", percent: 50, decision, criteria: "c", tracks: [], notes: [] }],
    });
    await t.mutation(internal.ingest.readiness, readiness("continue"));
    await t.mutation(internal.ingest.readiness, readiness("pass"));
    await t.mutation(internal.ingest.readiness, readiness("pass"));

    let inbox = await boss.as.query(api.notifications.inbox, {});
    expect(inbox!.items.map((i) => i.title)).toEqual(["Crypto passed validation", "R_75 sell closed in profit"]);
    expect(inbox!.items[1].body).toBe(
      "Entry 100.00\nStop loss 101.00\nTake profit 98.00\nClosed at 98.00, +2.00R\nDeriv, Swing 20d.",
    );

    await boss.as.mutation(api.notifications.markRead, { id: inbox!.items[0].id as Id<"notifications"> });
    expect((await boss.as.query(api.notifications.inbox, {}))!.unread).toBe(1);
    await boss.as.mutation(api.notifications.markRead, {});
    inbox = await boss.as.query(api.notifications.inbox, {});
    expect(inbox!.unread).toBe(0);
  });

  test("push devices are saved per user and can be removed", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: "k", auth: "a" };
    await boss.as.mutation(api.notifications.subscribePush, sub);
    await boss.as.mutation(api.notifications.subscribePush, sub);
    expect((await boss.as.query(api.notifications.prefs, {}))!.pushDevices).toEqual([sub.endpoint]);
    await expect(boss.as.mutation(api.notifications.subscribePush, { ...sub, endpoint: "http://evil" })).rejects.toThrow();
    await boss.as.mutation(api.notifications.unsubscribePush, { endpoint: sub.endpoint });
    expect((await boss.as.query(api.notifications.prefs, {}))!.pushDevices).toEqual([]);
  });
});

describe("savePrefs arguments", () => {
  test("rejects extra fields, so the client must send only the five settings", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, "ephraimlichuma.w@gmail.com");
    const prefs = (await boss.as.query(api.notifications.prefs, {}))!;
    // What the settings screen used to send: the whole prefs object.
    await expect(boss.as.mutation(api.notifications.savePrefs, prefs as never)).rejects.toThrow(/extra field|Validator/i);
    const { markets, newSignals, outcomes, validation, minConfidence } = prefs;
    await boss.as.mutation(api.notifications.savePrefs, { markets, newSignals, outcomes, validation, minConfidence });
  });
});
