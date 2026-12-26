import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { disablePush, repairPush, sameKey } from "../lib/pwa";

const KEY = "AQID", OTHER = "BAUG"; // bytes 1 2 3 and 4 5 6
const bytes = (...b: number[]) => new Uint8Array(b).buffer;
type Sub = { endpoint: string; options: { applicationServerKey: ArrayBuffer }; toJSON: () => object; unsubscribe: () => Promise<boolean> };
let current: Sub | null;
let made: number;
const sub = (endpoint: string, key = bytes(1, 2, 3)): Sub => ({
  endpoint, options: { applicationServerKey: key }, toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }), unsubscribe: async () => { current = null; return true; },
});

beforeEach(() => {
  current = null;
  made = 0;
  const store = new Map<string, string>();
  const reg = { pushManager: { getSubscription: async () => current, subscribe: async () => (current = sub(`new${++made}`)) } };
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal("window", { Notification: {}, PushManager: {} });
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("navigator", { userAgent: "iPhone", serviceWorker: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } });
});
afterEach(() => vi.unstubAllGlobals());

test("a healthy device is left alone", async () => {
  current = sub("a");
  expect(await repairPush(KEY, ["a"])).toBeNull();
});
test("the server forgot this device: it is registered again without a new subscription", async () => {
  current = sub("a");
  expect((await repairPush(KEY, []))!.endpoint).toBe("a");
  expect(made).toBe(0);
});
test("the phone dropped its subscription: a new one is made, unless it was switched off here", async () => {
  current = sub("a");
  await repairPush(KEY, ["a"]); // seen working
  current = null;
  expect((await repairPush(KEY, ["a"]))!.endpoint).toBe("new1");
  await disablePush();
  expect(await repairPush(KEY, [])).toBeNull();
});
test("the server's key changed: the old subscription is replaced", async () => {
  current = sub("a");
  expect(sameKey(current.options.applicationServerKey, OTHER)).toBe(false);
  expect((await repairPush(OTHER, ["a"]))!.endpoint).toBe("new1");
});
test("nothing happens without permission", async () => {
  vi.stubGlobal("Notification", { permission: "default" });
  current = sub("a");
  expect(await repairPush(KEY, [])).toBeNull();
});
