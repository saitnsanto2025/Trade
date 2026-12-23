import type { Phase } from "./engine";
import { PLAN } from "./simulate";

/*
 * One person's own DCA plan for one coin or stock. The weekly saving is added
 * by itself every Monday, as in the backtest, so a week nobody recorded still
 * counts. Everything shown is worked out from the records, so undoing one
 * simply removes it.
 */

const DAY = 86_400_000;
export const WEEK = 7 * DAY;

export type Rate = { week: number; weekly: number }; // the weekly saving from that week on
export type WeekPrice = { week: number; price: number };
export type Plan = { startWeek: number; startCash: number; startUnits: number; startPrice: number; rates: Rate[]; prices: WeekPrice[] };
export type Entry =
  | { kind: "buy"; at: number; money: number; units: number } // money: everything paid, fees included
  | { kind: "sell"; at: number; money: number; units: number } // money: what arrived, after fees
  | { kind: "skip"; at: number; money: number; units: number } // did nothing this week
  | { kind: "fix"; at: number; money: number; units: number; price?: number } // true cash and units, as counted by the owner
  | { kind: "split"; at: number; money: number; units: number }; // units: how many each old share became

/** Monday 00:00 UTC of the week holding `t`. The epoch was a Thursday. */
export function weekOf(t: number) {
  return Math.floor((t + 3 * DAY) / WEEK) * WEEK - 3 * DAY;
}

/** The newest item at or before `week`; items are in week order. */
function asOf<T extends { week: number }>(items: T[], week: number): T | undefined {
  let found: T | undefined;
  for (const x of items) if (x.week <= week) found = x;
  return found;
}
export const weeklyAt = (p: Pick<Plan, "rates">, week: number) => asOf(p.rates, week)?.weekly ?? 0;

export type State = {
  cash: number;
  units: number;
  putIn: number; // starting worth plus everything saved since
  everyWeekUnits: number; // had the same money been spent at once, every time
  unrecorded: number; // finished weeks with no record
};

export function replay(p: Plan, entries: Entry[], now: number): State {
  const s: State = {
    cash: p.startCash,
    units: p.startUnits,
    putIn: p.startCash + p.startUnits * p.startPrice,
    everyWeekUnits: p.startUnits + p.startCash / p.startPrice,
    unrecorded: 0,
  };
  const sorted = [...entries].sort((a, b) => a.at - b.at);
  const thisWeek = weekOf(now);
  let k = 0;
  for (let w = p.startWeek; w <= thisWeek; w += WEEK) {
    const price = asOf(p.prices, w)?.price ?? p.startPrice;
    const add = (money: number) => {
      s.cash += money;
      s.putIn += money;
      s.everyWeekUnits += money / price;
    };
    add(weeklyAt(p, w));
    let any = false;
    for (; k < sorted.length && sorted[k].at < w + WEEK; k++) {
      const e = sorted[k];
      any = true;
      if (e.kind === "buy") {
        // Spending more than the reserve means extra money was put in.
        if (e.money > s.cash) add(e.money - s.cash);
        s.cash -= e.money;
        s.units += e.units;
      } else if (e.kind === "sell") {
        s.cash += e.money;
        s.units -= e.units;
      } else if (e.kind === "fix") {
        add(e.money - s.cash);
        // Units owned but never recorded came with their own worth.
        const extra = e.units - s.units;
        s.putIn += extra * (e.price ?? price);
        s.everyWeekUnits += extra;
        s.units = e.units;
      } else if (e.kind === "split") {
        s.units *= e.units;
        s.everyWeekUnits *= e.units;
      }
    }
    if (!any && w < thisWeek) s.unrecorded++;
  }
  if (Math.abs(s.units) < 1e-10) s.units = 0;
  if (Math.abs(s.cash) < 1e-7) s.cash = 0;
  return s;
}

export type Order = { buy: number; sell: number; sellUnits: number; all: boolean };

/**
 * This week's order: the same arithmetic the backtest uses. `cutDue` means the
 * trend broke and no buy phase has come since, so anything still held is sold
 * however late it is.
 */
export function weekOrder(phase: Phase, cutDue: boolean, s: Pick<State, "cash" | "units">, weekly: number, price: number): Order {
  const cents = (x: number) => Math.round(x * 100) / 100;
  const share = cutDue ? 1 : PLAN.sell[phase];
  const sellUnits = s.units * share;
  if (sellUnits * price >= 0.01) return { buy: 0, sell: cents(sellUnits * price), sellUnits, all: share === 1 };
  const reserve = Math.max(0, s.cash - weekly);
  const buy = Math.min(weekly * PLAN.invest[phase] + reserve * PLAN.reserve[phase], Math.max(0, s.cash));
  return { buy: cents(buy), sell: 0, sellUnits: 0, all: false };
}
