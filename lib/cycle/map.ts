import { PHASES } from "./assets";
import { DEFAULTS as D, type Day, type Phase } from "./engine";

/*
 * The eight points of the cycle drawing, in order, with what to do at each.
 * The wording of `when` follows phaseOf in engine.ts; the amounts follow PLAN
 * in simulate.ts. A test checks both, so the map can't drift from the signals.
 */
export type Stage = { phase: Phase; short: string; when: string; tone: "buy" | "late" | "sell" };

export const STAGES: Stage[] = [
  { phase: "SDCA_BUY", tone: "buy", short: "Weekly saving + 10% of reserve", when: `Score ${D.value} or less, price below its 100-day average` },
  { phase: "LUMP_SUM", tone: "buy", short: "Weekly saving + half of reserve", when: `Crossed above its 100-day average in the last ${D.flipDays} days, score under ${D.manageTo}` },
  { phase: "DCA", tone: "buy", short: "Weekly saving + 10% of reserve", when: `Above its 100-day average, score up to ${D.dcaTo}` },
  { phase: "DCA_MANAGE", tone: "late", short: "Keep buying, expect less", when: `Above its 100-day average, score ${D.dcaTo} to ${D.manageTo}` },
  { phase: "DCA_SMALLCAPS", tone: "late", short: "Keep buying, with care", when: `Above its 100-day average, score ${D.manageTo} to ${D.sell}` },
  { phase: "SDCA_SELL", tone: "sell", short: "Sell 5% of it each week", when: `Score ${D.sell} or more` },
  { phase: "CUT", tone: "sell", short: "Sell it all, keep the cash", when: `Crossed below its 100-day average in the last ${D.flipDays} days, score ${D.value} to ${D.sell}` },
  { phase: "AVOID", tone: "sell", short: "Buy nothing, keep saving", when: `Below its 100-day average for longer, score ${D.value} to ${D.sell}` },
];

const DAY = 86_400_000;
/** How far back "moved here" looks for each timeframe button. Readings are daily, so a day is the shortest. */
export const LOOKBACK: Record<string, { days: number; text: string }> = {
  "4h": { days: 1, text: "day" },
  "1d": { days: 1, text: "day" },
  "1w": { days: 7, text: "week" },
  "1m": { days: 31, text: "month" },
  "1y": { days: 365, text: "year" },
};

export type Move = { t: number; p: string };

/** The phase a year ago, then each change since. */
export function moves(t: number[], days: Pick<Day, "phase">[]): Move[] {
  const out: Move[] = [];
  const from = (t.at(-1) ?? 0) - 366 * DAY;
  days.forEach((d, i) => {
    if (t[i] >= from && d.phase && out.at(-1)?.p !== d.phase) out.push({ t: t[i], p: d.phase });
  });
  return out;
}

/** The phase it was in `days` before its last reading, or null if that isn't known or it hasn't changed. */
export function cameFrom(m: Move[], asOf: number | undefined, days: number, now: string): Phase | null {
  if (asOf === undefined) return null;
  const then = m.filter((x) => x.t <= asOf - days * DAY).at(-1)?.p;
  return then && then !== now && then in PHASES ? (then as Phase) : null;
}
