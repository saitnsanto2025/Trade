/*
 * Can an order really be filled? Thinly traded shares, common on the NSE, move
 * against anyone who takes too much of a day's trading. The usual cap is a
 * tenth of a typical day (see docs/OPEN_SOURCE.md).
 */
export const MAX_SHARE = 0.1;
const DAYS = 20;

/** Median value traded a day over the last 20 trading days. Days with no volume reported are skipped; days with none traded count as zero. */
export function typicalTurnover(rows: { c: number; v?: number }[]): number | undefined {
  const x = rows.slice(-DAYS).flatMap((r) => (r.v === undefined ? [] : [r.v * r.c])).sort((a, b) => a - b);
  if (x.length < DAYS / 2) return undefined;
  return (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2;
}

const big = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** A warning when an order is too large for how much the share trades, or null when it is fine. */
export function fillNote(order: number, turnover: number | null | undefined, currency: string): string | null {
  if (turnover == null || !(order > 0)) return null;
  if (turnover === 0) return "On most recent days nobody traded this share, so you may not be able to buy or sell it.";
  const share = order / turnover;
  if (share <= MAX_SHARE) return null;
  const days = Math.ceil(share / MAX_SHARE - 1e-9);
  const size = share < 1 ? `${Math.round(share * 100)}% of` : share < 1.05 ? "as much as" : `${share.toFixed(1)} times`;
  return `This order is ${size} what trades on a typical day (${currency} ${big(turnover)}). Use limit orders${days <= 60 ? ` and spread it over about ${days} trading days` : ""}, or expect a worse price.`;
}
