import { describe, expect, test } from "vitest";
import { byDay, dayKey, monthGrid, summarize, tradeValues } from "../lib/calendar";

const T = (d: string) => new Date(d).getTime();

describe("calendar", () => {
  const trades = [
    { t: T("2026-10-01T10:00:00"), r: 2, market: "deriv" },
    { t: T("2026-10-01T15:00:00"), r: -1, market: "deriv" },
    { t: T("2026-10-02T09:00:00"), r: -1, market: "us" },
  ];

  test("fixed sizing risks a set share of the starting capital", () => {
    expect(tradeValues(trades, "money", "fixed", 10000, 1)).toEqual([200, -100, -100]);
  });

  test("compounding sizes from the running balance", () => {
    const v = tradeValues(trades, "money", "compounding", 10000, 1);
    expect(v[0]).toBeCloseTo(200);
    expect(v[1]).toBeCloseTo(-102);
    expect(v[2]).toBeCloseTo(-100.98);
  });

  test("days sum their trades and count wins", () => {
    const days = byDay(trades, tradeValues(trades, "r", "fixed", 0, 1));
    const oct1 = days.get(dayKey(T("2026-10-01T10:00:00")))!;
    expect(oct1).toMatchObject({ value: 1, trades: 2, wins: 1 });
    const s = summarize([...days.values()]);
    expect(s).toMatchObject({ total: 0, trades: 3, green: 1, red: 1 });
    expect(s.winRate).toBeCloseTo(1 / 3);
  });

  test("month grid starts on Monday", () => {
    const weeks = monthGrid(2025, 9); // October 2025 starts on a Wednesday
    expect(weeks[0].slice(0, 2)).toEqual([null, null]);
    expect(weeks[0][2]?.getDate()).toBe(1);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
});
