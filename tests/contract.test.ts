/// <reference types="vite/client" />
/**
 * Contract test: replays payloads captured from the two bots' own test suites
 * (mt5: internal/platform, Data-collector: app/test_publish_to_platform.py)
 * through the real /ingest endpoint and validators.
 */
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import { HIDDEN_MARKETS } from "../lib/markets";
import schema from "../convex/schema";
import mt5 from "./fixtures/mt5_payloads.json";
import stockai from "./fixtures/stockai_payloads.json";

HIDDEN_MARKETS.length = 0; // the bots' payloads must keep working for hidden markets too
const modules = import.meta.glob("../convex/**/*.ts");
const SECRET = "x".repeat(40);

test("both bots' payloads are accepted and show up on the desk", async () => {
  process.env.INGEST_SECRET = SECRET;
  const t = convexTest(schema, modules);
  for (const payload of [...mt5, ...stockai]) {
    const res = await t.fetch("/ingest", {
      method: "POST",
      headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(res.status, `${(payload as { kind: string }).kind}: ${await res.clone().text()}`).toBe(200);
  }
  const userId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("users", { email: "ephraimlichuma.w@gmail.com" });
    await ensureProfile(ctx, id, { email: "ephraimlichuma.w@gmail.com" });
    return id;
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  const overview = await as.query(api.markets.overview, {});
  const byMarket = Object.fromEntries(overview!.map((m) => [m.market, m]));
  expect(byMarket.deriv.readiness.decision).toBe("continue");
  // Crypto comes from the DCA cycle engine; the nightly job's version is ignored.
  expect(byMarket.crypto.readiness.decision).toBe("not_started");
  expect(byMarket.crypto.liveSignals).toBe(0);
  expect(byMarket.us.readiness.percent).toBe(50);
  expect(byMarket.nse.readiness.etaDate).toBeGreaterThan(0);

  const instruments = await as.query(api.candles.instruments, { market: "all" });
  expect(instruments!.map((i) => i.key)).toEqual(
    expect.arrayContaining(["deriv:R_75", "us:NVDA", "nse:IMH"]),
  );
  const perf = await as.query(api.markets.performance, { market: "all", days: 100000 });
  expect(perf!.trades).toBeGreaterThanOrEqual(1);
});
