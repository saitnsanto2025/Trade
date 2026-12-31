// @vitest-environment node
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";

const send = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ sendNotification: send, setVapidDetails: vi.fn() }));
const modules = import.meta.glob("../convex/**/*.ts");

const refuse = (statusCode: number) => Promise.reject(Object.assign(new Error("no"), { statusCode }));
const phone = "https://web.push.apple.com/phone";

/** Runs a test alert without waiting out its real 8-second pause. */
async function skipWait<T>(p: Promise<T>) {
  let done = false;
  void p.finally(() => (done = true)).catch(() => {});
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return p;
}

async function setup() {
  const t = convexTest(schema, modules);
  const add = async (email: string) => {
    const id = await t.run(async (ctx) => {
      const u = await ctx.db.insert("users", { email });
      const p = await ensureProfile(ctx, u, { email });
      if (p) await ctx.db.patch(p, { status: "approved" });
      return u;
    });
    return { id, as: t.withIdentity({ subject: `${id}|s` }) };
  };
  const me = await add("ephraimlichuma.w@gmail.com");
  await me.as.mutation(api.notifications.subscribePush, { endpoint: phone, p256dh: "k", auth: "a" });
  return { t, me, other: await add("b@example.com") };
}
beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });

test("a test alert reaches the caller's own device and says what went wrong when it can't", async () => {
  const { t, me, other } = await setup();
  const run = () => skipWait(me.as.action(api.push.test, { endpoint: phone }));
  expect(await run()).toMatchObject({ ok: true });
  expect(JSON.parse(send.mock.calls[0][1])).toMatchObject({ title: "Test alert", url: "/" });
  expect(send.mock.calls[0][2]).toMatchObject({ TTL: 86_400, urgency: "high" });

  send.mockImplementationOnce(() => refuse(403));
  expect((await run()).text).toContain("refused the server's keys");
  send.mockImplementationOnce(() => Promise.reject(new Error("timeout")));
  expect((await run()).text).toContain("couldn't be reached");

  // Nobody can send to someone else's device.
  send.mockClear();
  expect(await skipWait(other.as.action(api.push.test, { endpoint: phone }))).toMatchObject({ ok: false });
  expect(send).not.toHaveBeenCalled();

  // An expired registration is dropped, and the app is told so it can register again.
  send.mockImplementationOnce(() => refuse(410));
  expect((await run()).text).toContain("expired");
  expect((await me.as.query(api.notifications.prefs, {}))!.pushDevices).toEqual([]);
  expect((await run()).text).toContain("no record of this device");
  await t.finishInProgressScheduledFunctions();
});

test("missing server keys are reported, not ignored", async () => {
  const { me } = await setup();
  vi.stubEnv("VAPID_PRIVATE_KEY", "");
  expect((await skipWait(me.as.action(api.push.test, { endpoint: phone }))).text).toContain("keys are missing");
});

test("one broken device doesn't stop the others, and refusals are counted", async () => {
  const { t, me } = await setup();
  await me.as.mutation(api.notifications.subscribePush, { endpoint: "https://fcm.googleapis.com/laptop", p256dh: "k", auth: "a" });
  await me.as.mutation(api.notifications.subscribePush, { endpoint: "https://fcm.googleapis.com/old", p256dh: "k", auth: "a" });
  send.mockImplementation((s: { endpoint: string }) => (s.endpoint === phone ? refuse(500) : s.endpoint.endsWith("old") ? refuse(404) : Promise.resolve({})));
  const m = { userId: me.id, title: "x", body: "", url: "/", tag: "x" };
  expect(await t.action(internal.push.send, { messages: [m, m] })).toEqual({ sent: 2, removed: 1, failed: 2 });
});

test("a stock signal and the Monday plan are both pushed, and the plan opens My plan", async () => {
  const { t, me } = await setup();
  const now = Math.floor(Date.now() / 1000);
  await t.mutation(internal.ingest.signals, {
    source: "stock-ai",
    items: [{ externalId: "n", market: "nse", symbol: "TOTL", side: "buy", action: "BUY", strategy: "60d", entry: 30, stop: 27, confidence: 12, holdMinutes: 100_000, holdLabel: "60 sessions", validFrom: now, validUntil: now + 8_000_000, currency: "KES", analytics: {} }],
  });
  await t.run((ctx) => ctx.db.insert("cycle", { key: "crypto:BTCUSDT", market: "crypto", symbol: "BTCUSDT", name: "Bitcoin", currency: "USDT", phase: "SDCA_BUY", score: 7, up: false, since: 1, price: 50_000, asOf: Date.now() - 86_400_000, indicators: [], sources: [], startedAt: 1, updatedAt: 1 }));
  await me.as.mutation(api.plans.save, { key: "crypto:BTCUSDT", weekly: 20 });
  await t.mutation(internal.plans.remind, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const pushed = send.mock.calls.map((c) => JSON.parse(c[1]));
  expect(pushed.map((p) => p.title)).toEqual(["Buy TOTL, NSE Kenya", "NSE Kenya today", "US stocks today", "Crypto today", expect.stringMatching(/DCA plan this week/)]);
  expect(pushed[0].url).toContain("market=nse&signal=");
  expect(pushed[4]).toMatchObject({ url: "/?open=plan", body: expect.stringContaining("BTC: buy USDT 20.00") });
  const items = (await me.as.query(api.notifications.inbox, {}))!.items;
  expect(items.find((i) => i.title.includes("DCA plan"))!.plan).toBe(true);
});
