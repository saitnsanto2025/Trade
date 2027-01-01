import { afterEach, expect, test, vi } from "vitest";
import { IDLE_MS, RETRY_MS, decide, placeAfterUpdate, reloadFor, savePlace, type Moment } from "../lib/update";

const now = 1e12;
const at = (x: Partial<Moment>) => decide({ live: "b", mine: "a", now, hidden: false, typing: false, lastTouch: now - IDLE_MS, tried: null, ...x });

test("nothing happens on the live version, offline, or in development", () => {
  expect(at({ live: "a" })).toBe("none");
  expect(at({ live: null })).toBe("none");
  expect(at({ mine: "dev" })).toBe("none");
});
test("a new version loads when idle or in the background", () => {
  expect(at({})).toBe("reload");
  expect(at({ hidden: true, lastTouch: now })).toBe("reload");
});
test("it waits for someone using the app, and never wipes typing", () => {
  expect(at({ lastTouch: now - 1000 })).toBe("wait");
  expect(at({ typing: true })).toBe("wait");
  expect(at({ typing: true, hidden: true })).toBe("wait");
});
test("a release that won't load can't reload for ever, but the next one still does", () => {
  const tried = { build: "b", at: now - 1000 };
  expect(at({ tried })).toBe("none");
  expect(at({ tried, live: "c" })).toBe("reload");
  expect(at({ tried: { build: "b", at: now - RETRY_MS } })).toBe("reload");
});

afterEach(() => vi.unstubAllGlobals());
test("the same screen comes back after an update, but not on an ordinary visit", () => {
  const kept = new Map<string, string>(), reload = vi.fn();
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.stubGlobal("window", { location: { reload } });
  const place = { market: "nse", timeframe: "1w", tab: "trade", view: "desk", signalId: null, instrumentKey: "nse:SCOM" };
  savePlace(place);
  expect(placeAfterUpdate()).toBeNull();
  expect(reloadFor("b")).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
  expect(placeAfterUpdate()).toEqual(place);
  expect(placeAfterUpdate(Date.now() + 60_000)).toBeNull();
});
test("no automatic reload where the browser can't remember trying", () => {
  const reload = vi.fn();
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("blocked"); } });
  vi.stubGlobal("window", { location: { reload } });
  expect(reloadFor("b")).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});
