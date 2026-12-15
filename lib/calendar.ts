export type ClosedTrade = { t: number; r: number; market: string };

export type Unit = "r" | "money";
export type Sizing = "fixed" | "compounding";

export type DayCell = { key: string; value: number; trades: number; wins: number };

/** Local-time date key, e.g. "2026-12-05". */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function monthKey(ms: number): string {
  return dayKey(ms).slice(0, 7);
}

/**
 * Turns closed trades into a profit per trade.
 *  - "r": the result in multiples of the amount risked.
 *  - "money" + "fixed": every trade risks riskPct of the starting capital.
 *  - "money" + "compounding": every trade risks riskPct of the running balance.
 * Trades must be in the same currency (the caller filters NSE/KES apart).
 */
export function tradeValues(
  trades: ClosedTrade[],
  unit: Unit,
  sizing: Sizing,
  capital: number,
  riskPct: number,
): number[] {
  if (unit === "r") return trades.map((t) => t.r);
  const risk = riskPct / 100;
  let balance = capital;
  return trades.map((t) => {
    const base = sizing === "compounding" ? balance : capital;
    const pnl = t.r * base * risk;
    balance += pnl;
    return pnl;
  });
}

export function byDay(trades: ClosedTrade[], values: number[]): Map<string, DayCell> {
  const out = new Map<string, DayCell>();
  trades.forEach((t, i) => {
    const key = dayKey(t.t);
    const cell = out.get(key) ?? { key, value: 0, trades: 0, wins: 0 };
    cell.value += values[i];
    cell.trades += 1;
    if (t.r > 0) cell.wins += 1;
    out.set(key, cell);
  });
  return out;
}

export function byMonth(trades: ClosedTrade[], values: number[]): Map<string, DayCell> {
  const out = new Map<string, DayCell>();
  trades.forEach((t, i) => {
    const key = monthKey(t.t);
    const cell = out.get(key) ?? { key, value: 0, trades: 0, wins: 0 };
    cell.value += values[i];
    cell.trades += 1;
    if (t.r > 0) cell.wins += 1;
    out.set(key, cell);
  });
  return out;
}

/** Weeks of a month, Monday first; null marks days outside the month. */
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function summarize(cells: DayCell[]) {
  const total = cells.reduce((a, c) => a + c.value, 0);
  const trades = cells.reduce((a, c) => a + c.trades, 0);
  const wins = cells.reduce((a, c) => a + c.wins, 0);
  const green = cells.filter((c) => c.value > 0).length;
  const red = cells.filter((c) => c.value < 0).length;
  const best = cells.length ? cells.reduce((a, c) => (c.value > a.value ? c : a)) : null;
  const worst = cells.length ? cells.reduce((a, c) => (c.value < a.value ? c : a)) : null;
  return { total, trades, winRate: trades ? wins / trades : null, green, red, best, worst };
}
