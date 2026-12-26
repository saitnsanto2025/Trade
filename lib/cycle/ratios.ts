/*
 * Return for the risk taken, from daily closes. Used to compare coins with
 * each other; it never changes a signal.
 *   Sharpe  counts every swing as risk, up or down
 *   Sortino counts only the falls
 *   Omega   all gains divided by all losses
 * A few huge days can flatter Omega, so it is also given without the ten best.
 */
export type Ratios = { days: number; sharpe: number; sortino: number; omega: number; omegaTrim: number };

export const RATIO_DAYS = 1460; // one four-year cycle, the same for every coin
const BEST = 10;

export function ratios(close: number[], window = RATIO_DAYS): Ratios | undefined {
  const c = close.slice(-(window + 1));
  if (c.length < window + 1) return undefined; // unequal periods can't be compared
  const r = c.slice(1).map((x, i) => x / c[i] - 1);
  const n = r.length;
  const mean = r.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const down = Math.sqrt(r.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / n);
  const loss = r.reduce((a, b) => a + Math.max(0, -b), 0);
  if (!sd || !down || !loss) return undefined;
  const gains = r.filter((x) => x > 0).sort((a, b) => b - a);
  const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
  const year = Math.sqrt(365);
  return { days: n, sharpe: (mean / sd) * year, sortino: (mean / down) * year, omega: sum(gains) / loss, omegaTrim: sum(gains.slice(BEST)) / loss };
}

/** The highest daily close so far, and when. */
export function peak(t: number[], close: number[]): { price: number; t: number } | undefined {
  let at = -1;
  close.forEach((c, i) => { if (at < 0 || c >= close[at]) at = i; });
  return at < 0 ? undefined : { price: close[at], t: t[at] };
}
