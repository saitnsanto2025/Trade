/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import { isHidden, visibleMarket } from "../lib/markets";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const NOW = Math.floor(Date.now() / 1000);
const sig = (id: string, market: "deriv" | "us", symbol: string) => ({
  externalId: id, market, symbol, side: "buy" as const, action: "BUY", strategy: "x", entry: 100, stop: 99, target1: 103, confidence: 80,
  holdMinutes: 240, holdLabel: "4 hours", validFrom: NOW, validUntil: NOW + 14_400, currency: "USD", analytics: {},
});

test("Deriv is recorded but never shown, and sends only its validation result", async () => {
  const t = convexTest(schema, modules);
  const email = "ephraimlichuma.w@gmail.com";
  const id = await t.run(async (ctx) => { const u = await ctx.db.insert("users", { email }); await ensureProfile(ctx, u, { email }); return u; });
  const as = t.withIdentity({ subject: `${id}|s` });
  // An alert from before it was hidden.
  await t.run((ctx) => ctx.db.insert("notifications", { userId: id, kind: "signal", market: "deriv", tone: "buy", title: "Old", body: "", read: false, createdAt: 1 }));

  await t.mutation(internal.ingest.signals, { source: "mt5", items: [sig("d1", "deriv", "R_75"), sig("d2", "deriv", "BOOM1000")] });
  await t.mutation(internal.ingest.signals, { source: "stock-ai", items: [sig("u1", "us", "NVDA")] });
  await t.mutation(internal.ingest.outcomes, { items: [{ externalId: "d1", status: "lost", outcomeR: -1, closedAt: NOW }] });
  await t.mutation(internal.ingest.readiness, {
    items: [{ market: "deriv", stage: "Failed", percent: 100, decision: "fail", criteria: "", tracks: [], notes: [] }],
  });

  // Recorded.
  const stored = await t.run((ctx) => ctx.db.query("signals").collect());
  expect(stored.filter((s) => s.market === "deriv").map((s) => s.status).sort()).toEqual(["active", "lost"]);

  // Not shown, even when asked for by name.
  for (const market of ["all", "deriv"]) {
    expect((await as.query(api.signals.board, { market, horizon: "all" }))!.some((s) => s.market === "deriv")).toBe(false);
    expect((await as.query(api.candles.instruments, { market }))!.some((i) => i.market === "deriv")).toBe(false);
    expect(await as.query(api.markets.calendar, { market, from: 0, to: 1 })).toEqual([]);
    expect((await as.query(api.markets.performance, { market }))!.trades).toBe(0);
  }
  expect((await as.query(api.signals.board, { market: "all", horizon: "all" }))!.map((s) => s.symbol)).toEqual(["NVDA"]);
  expect((await as.query(api.markets.overview, {}))!.map((m) => m.market)).toEqual(["us", "nse", "crypto"]);

  const inbox = (await as.query(api.notifications.inbox, {}))!;
  expect(inbox.items.map((i) => [i.market, i.kind]).sort()).toEqual([["deriv", "validation"], ["us", "signal"]]);
  expect(inbox.unread).toBe(2);
});

test("a saved or linked Deriv view opens on all markets", () => {
  expect(isHidden("deriv")).toBe(true);
  expect(visibleMarket("deriv")).toBe("all");
  expect(visibleMarket("nse")).toBe("nse");
});
