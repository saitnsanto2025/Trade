import { analyse, type Day, type Phase, type Series } from "./engine";
import { PHASES } from "./assets";
import { PLAN, simulate, steadyMix } from "./simulate";

const DAY = 86_400_000;
export const STRATEGY = "DCA cycle";
/** Stocks need a 200-day average plus 60 days to rank it against. */
export const STOCK_MIN_BARS = 260;
export const STOCK_MAX_AGE_DAYS = 6; // covers a long weekend

export type Market = "us" | "nse" | "crypto";
export type Snapshot = {
  market: Market;
  symbol: string;
  name?: string;
  currency: string;
  phase: Phase | null;
  score: number | null;
  up: boolean | null;
  since: number; // when this phase began, ms
  price: number | null;
  asOf: number | null; // last closed day used, ms
  problem?: string; // why there is no phase
  test?: StockTest;
};

/** Costs assumed for each trade, one way. NSE brokerage and levies are high. */
export const STOCK_COST = { us: 0.001, nse: 0.015 } as const;
const TEST_MIN_BARS = 250; // about a year of signals

/** The same rules run over this stock's own stored prices. */
export type StockTest = {
  from: number;
  plan: number; // what each 1.00 saved became
  weekly: number;
  mix: number;
  planDrop: number;
  weeklyDrop: number;
};

export function testStock(market: "us" | "nse", s: Series, days: Day[]): StockTest | undefined {
  const n = s.t.length;
  // Start where live signals would have: once every indicator has its history.
  const from = STOCK_MIN_BARS;
  if (!days[from - 1]?.phase || n - from < TEST_MIN_BARS) return undefined;
  const cost = STOCK_COST[market];
  const plan = simulate(s.close, days, from, n - 1, PLAN, cost, 100, 5);
  const weekly = simulate(s.close, days, from, n - 1, null, cost, 100, 5);
  const mix = steadyMix(s.close, from, n - 1, plan.invested, cost, 100, 5);
  return {
    from: s.t[from], plan: plan.multiple, weekly: weekly.multiple, mix: mix.multiple,
    planDrop: plan.maxDrawdown, weeklyDrop: weekly.maxDrawdown,
  };
}

function testLine(t: StockTest) {
  const since = new Date(t.from).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return `Backtest on this stock since ${since}: each 1.00 saved became ${t.plan.toFixed(2)} on this plan, ${t.weekly.toFixed(2)} buying every week`;
}

/** First day of the current unbroken phase. */
export function phaseStart(t: number[], days: Day[]) {
  let i = days.length - 1;
  const p = days[i].phase;
  while (i > 0 && days[i - 1].phase === p) i--;
  return t[i];
}

/**
 * Keeps only the days after the last split-sized jump. Stored prices from
 * before a share split or bonus issue aren't comparable, and would make the
 * stock look like a bargain.
 */
export function afterSplit(s: Series): Series {
  let from = 0;
  for (let i = 1; i < s.close.length; i++) {
    const r = s.close[i] / s.close[i - 1];
    if (r < 0.55 || r > 1.8) from = i;
  }
  return from ? { t: s.t.slice(from), close: s.close.slice(from), volume: s.volume?.slice(from) } : s;
}

export function stockSnapshot(
  id: { market: "us" | "nse"; symbol: string; name?: string; currency: string },
  raw: Series,
  now: number,
): Snapshot {
  const s = afterSplit(raw);
  const n = s.t.length;
  const last = n ? s.t[n - 1] : null;
  const base = { ...id, phase: null, score: null, up: null, since: last ?? now, price: n ? s.close[n - 1] : null, asOf: last };
  if (last == null) return { ...base, problem: "No prices received yet." };
  if (now - last > (STOCK_MAX_AGE_DAYS + 1) * DAY) {
    return { ...base, problem: `Prices stopped on ${new Date(last).toISOString().slice(0, 10)}. The nightly job isn't sending new ones, so no signal is given.` };
  }
  if (n < STOCK_MIN_BARS) return { ...base, problem: `Only ${n} days of ${n < raw.t.length ? "prices since a split-sized jump" : "prices so far"}; ${STOCK_MIN_BARS} are needed for a signal.` };
  const { days } = analyse(s, { params: { minHistory: 60 } });
  const d = days[n - 1];
  if (!d.phase) return { ...base, problem: "Not enough price history for a signal." };
  return { ...base, phase: d.phase, score: d.score, up: d.up, since: phaseStart(s.t, days), test: testStock(id.market, s, days) };
}

/** The signal row for the board. Seconds for times, as /ingest expects. */
export function toSignal(x: Snapshot, now: number, extra: string[] = []) {
  if (x.price == null || !(x.price > 0)) return null;
  const ph = x.phase ? PHASES[x.phase] : null;
  const score = x.score ?? 50;
  const cheapness = Math.round(100 - score);
    return {
    externalId: `cycle:${x.market}:${x.symbol}:${x.phase ?? "WAIT"}:${new Date(x.since).toISOString().slice(0, 10)}`,
    market: x.market,
    symbol: x.symbol,
    name: x.name,
    side: ph?.side ?? ("neutral" as const),
    action: ph?.action ?? "WAIT",
    strategy: STRATEGY,
    entry: x.price,
    confidence: !ph ? 0 : ph.bias === "long" ? cheapness : x.phase === "SDCA_SELL" ? Math.round(score) : 50,
    confidenceNote: !ph
      ? "No signal: see the reason below."
      : ph.bias === "long"
        ? "How cheap it is against its own last four years. Not a win probability."
        : x.phase === "SDCA_SELL"
          ? "How expensive it is against its own last four years. Not a win probability."
          : "This phase follows the trend, so it has no value score.",
    holdMinutes: 30 * 1440,
    holdLabel: ph ? "Weekly, until the phase changes" : "—",
    validFrom: Math.floor(x.since / 1000),
    validUntil: Math.floor(now / 1000) + 3 * 86400,
    currency: x.currency,
    analytics: {
      reasons: ph
        ? [
            ph.why,
            `Cycle score ${Math.round(score)} of 100 (0 is cheapest)`,
            `Trend is ${x.up ? "positive" : "negative"}: price is ${x.up ? "above" : "below"} its 100-day average`,
            ...extra,
            ...(x.test ? [testLine(x.test)] : x.market === "crypto" ? [] : ["Too little price history to backtest this stock"]),
          ]
        : [x.problem ?? "No signal yet."],
      trend: x.up == null ? undefined : x.up ? "Positive" : "Negative",
      score: x.score == null ? undefined : Math.round(x.score * 10) / 10,
      phase: ph?.name,
      plan: ph?.plan,
    },
  };
}
