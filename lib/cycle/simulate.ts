import type { Day, Phase } from "./engine";

/*
 * What following the plan would have done with real weekly savings.
 * Signals use day i's close; orders fill at day i+1's close, less costs.
 */

export type Plan = {
  /** Share of the week's saving to invest in each phase. */
  invest: Record<Phase, number>;
  /** Share of the saved-up cash reserve to invest each week in each phase. */
  reserve: Record<Phase, number>;
  /** Share of the holding to sell each week in each phase. */
  sell: Record<Phase, number>;
};

export const PLAN: Plan = {
  invest: { SDCA_BUY: 1, LUMP_SUM: 1, DCA: 1, DCA_MANAGE: 1, DCA_SMALLCAPS: 1, SDCA_SELL: 0, CUT: 0, AVOID: 0 },
  reserve: { SDCA_BUY: 0.1, LUMP_SUM: 0.5, DCA: 0.1, DCA_MANAGE: 0.1, DCA_SMALLCAPS: 0.1, SDCA_SELL: 0, CUT: 0, AVOID: 0 },
  sell: { SDCA_BUY: 0, LUMP_SUM: 0, DCA: 0, DCA_MANAGE: 0, DCA_SMALLCAPS: 0, SDCA_SELL: 0.05, CUT: 1, AVOID: 0 },
};

export type Result = {
  saved: number;
  value: number;
  multiple: number;
  maxDrawdown: number; // worst fall of the whole pot (coins + cash), excluding new savings
  invested: number; // average share of the pot held in coins
  trades: number;
  worthPerDay: number[];
};

export function simulate(
  close: number[],
  days: Pick<Day, "phase">[],
  from: number,
  to: number,
  plan: Plan | null, // null = plain DCA: buy every week, never sell
  cost = 0.002,
  weekly = 100,
  week = 7, // bars in a week: 7 for crypto, 5 for stocks
): Result {
  let cash = 0, coins = 0, saved = 0, trades = 0, invested = 0;
  let index = 1, peak = 1, dd = 0, prev = 0;
  const worth: number[] = [];
  for (let i = from; i <= to; i++) {
    const px = close[i];
    // Unitised value, so savings going in don't hide a loss.
    const before = cash + coins * px;
    if (prev > 0) {
      index *= before / prev;
      peak = Math.max(peak, index);
      dd = Math.max(dd, 1 - index / peak);
    }
    if ((i - from) % week === 0) {
      cash += weekly;
      saved += weekly;
      const phase = i > 0 ? days[i - 1].phase : null; // yesterday's signal, today's fill
      let buy = 0, sell = 0;
      if (!plan) buy = cash;
      else if (phase) {
        buy = weekly * plan.invest[phase] + (cash - weekly) * plan.reserve[phase];
        sell = coins * plan.sell[phase];
      }
      if (sell > 0) { cash += sell * px * (1 - cost); coins -= sell; trades++; }
      if (buy > 0) { cash -= buy; coins += (buy * (1 - cost)) / px; trades++; }
    }
    prev = cash + coins * px;
    invested += prev > 0 ? (coins * px) / prev : 0;
    worth.push(prev);
  }
  return {
    saved, value: prev, multiple: prev / saved, maxDrawdown: dd,
    invested: invested / (to - from + 1), trades, worthPerDay: worth,
  };
}

/**
 * The fair yardstick: saves the same amounts and always keeps this fixed share
 * invested, with no timing. Beating it is what shows the timing adds something.
 */
export function steadyMix(close: number[], from: number, to: number, share: number, cost = 0.002, weekly = 100, week = 7) {
  let cash = 0, coins = 0, saved = 0, index = 1, peak = 1, dd = 0, prev = 0;
  for (let i = from; i <= to; i++) {
    const px = close[i];
    const before = cash + coins * px;
    if (prev > 0) {
      index *= before / prev;
      peak = Math.max(peak, index);
      dd = Math.max(dd, 1 - index / peak);
    }
    if ((i - from) % week === 0) {
      cash += weekly;
      saved += weekly;
      const move = share * (cash + coins * px) - coins * px;
      cash -= move + Math.abs(move) * cost;
      coins += move / px;
    }
    prev = cash + coins * px;
  }
  return { multiple: prev / saved, maxDrawdown: dd };
}
