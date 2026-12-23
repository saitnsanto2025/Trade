import type { Phase } from "./engine";
import { PLAN } from "./simulate";

/*
 * One person's own DCA plan for one coin or stock: what they started with, a
 * weekly amount, and what they recorded each week. Everything shown is worked
 * out from those records, so undoing one simply removes it.
 */

const DAY = 86_400_000;
const WEEK = 7 * DAY;

export type Start = { cash: number; units: number; price: number };
export type Entry = { week: number; saved: number; bought: number; sold: number; price: number; fee: number };
// bought and sold are money amounts; fee is money.

/** Monday 00:00 UTC of the week holding `t`. The epoch was a Thursday. */
export function weekOf(t: number) {
  return Math.floor((t + 3 * DAY) / WEEK) * WEEK - 3 * DAY;
}

export type State = {
  cash: number;
  units: number;
  putIn: number; // starting worth plus everything saved
  everyWeekUnits: number; // had the same money bought at once, every time
};

export function replay(start: Start, entries: Entry[]): State {
  const s: State = {
    cash: start.cash,
    units: start.units,
    putIn: start.cash + start.units * start.price,
    everyWeekUnits: start.units + (start.price > 0 ? start.cash / start.price : 0),
  };
  for (const e of [...entries].sort((a, b) => a.week - b.week)) {
    s.cash += e.saved - e.bought + e.sold - e.fee;
    s.units += (e.bought - e.sold) / e.price;
    s.putIn += e.saved;
    s.everyWeekUnits += e.saved / e.price;
  }
  // Selling everything can leave dust from rounding.
  if (Math.abs(s.units) < 1e-12) s.units = 0;
  if (Math.abs(s.cash) < 1e-9) s.cash = 0;
  return s;
}

export type Order = { buy: number; sell: number };

/** This week's order in money: the same arithmetic the backtest uses. */
export function weekOrder(phase: Phase, s: Pick<State, "cash" | "units">, weekly: number, price: number): Order {
  const buy = weekly * PLAN.invest[phase] + Math.max(0, s.cash) * PLAN.reserve[phase];
  const sell = s.units * price * PLAN.sell[phase];
  const cents = (x: number) => Math.round(x * 100) / 100;
  return { buy: cents(buy), sell: cents(sell) };
}
