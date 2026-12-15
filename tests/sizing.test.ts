import { describe, expect, test } from "vitest";
import { sizePosition } from "../lib/sizing";

const settings = { capitalUsd: 10000, capitalKes: 500000, riskPct: 1, maxPositionPct: 20, derivMultiplier: 1, defaultMarket: "all", defaultTimeframe: "1m" };

describe("sizePosition", () => {
  test("risks 1% of capital at the stop", () => {
    const s = sizePosition({ market: "crypto", side: "buy", action: "BUY", entry: 100, stop: 90, target1: 130, target2: null }, settings);
    if (!s.ok) throw new Error(s.reason);
    expect(s.units).toBeCloseTo(10); // 100 risk / 10 per unit
    expect(s.notional).toBeCloseTo(1000);
    expect(s.riskAmount).toBeCloseTo(100);
    expect(s.rr1).toBeCloseTo(3);
    expect(s.capped).toBe(false);
  });
  test("caps at the max position and rounds stocks to whole shares", () => {
    const s = sizePosition({ market: "us", side: "buy", action: "BUY", entry: 50, stop: 49.9, target1: 51, target2: null }, settings);
    if (!s.ok) throw new Error(s.reason);
    expect(s.capped).toBe(true);
    expect(s.units).toBe(40); // 2000 cap / 50
    expect(s.notional).toBe(2000);
  });
  test("uses KES capital for NSE and stake for Deriv multipliers", () => {
    const n = sizePosition({ market: "nse", side: "buy", action: "BUY", entry: 400, stop: 360, target1: 480, target2: null }, settings);
    if (!n.ok) throw new Error(n.reason);
    expect(n.currency).toBe("KES");
    expect(n.units).toBe(125);
    const d = sizePosition({ market: "deriv", side: "sell", action: "SELL", entry: 100, stop: 101, target1: 98, target2: null }, { ...settings, derivMultiplier: 50 });
    if (!d.ok) throw new Error(d.reason);
    expect(d.stake).toBeCloseTo(d.notional / 50);
  });
  test("refuses exits, missing stops and wrong-side stops", () => {
    expect(sizePosition({ market: "crypto", side: "sell", action: "AVOID", entry: 1, stop: null, target1: null, target2: null }, settings).ok).toBe(false);
    expect(sizePosition({ market: "crypto", side: "buy", action: "BUY", entry: 1, stop: null, target1: null, target2: null }, settings).ok).toBe(false);
    expect(sizePosition({ market: "crypto", side: "buy", action: "BUY", entry: 1, stop: 1.1, target1: 2, target2: null }, settings).ok).toBe(false);
  });
});
