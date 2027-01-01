import { analyse, type Day, type Phase, type Series } from "./engine";
import { PHASES } from "./assets";
import { moves, type Move } from "./map";
import { PLAN, simulate, steadyMix } from "./simulate";
import { CHECKED, troubled } from "./troubled";

const DAY = 86_400_000;
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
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
  caution?: string; // something prices can't show, for a phase that is still given
  test?: StockTest;
  cutSince?: number;
  moves?: Move[]; // phase changes over the last year
  turnover?: number; // value traded on a typical day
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

/** When the latest cut began, if no buy phase has come since. Until then, nothing should still be held. */
export function cutSince(t: number[], days: Day[]): number | undefined {
  let at: number | undefined;
  for (let i = days.length - 1; i >= 0; i--) {
    const p = days[i].phase;
    if (!p || PHASES[p].bias !== "out") break;
    if (p === "CUT") at = t[i];
    else if (at !== undefined) break;
  }
  return at;
}

const SETTLE_BARS = 5;

/** Trading days between two closes, holidays not known. */
function sessions(a: number, b: number) {
  let n = 0;
  for (let t = a + DAY; t <= b; t += DAY) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n++;
  }
  return Math.max(1, n);
}

const CHECK_BARS = 60;
/** Could one session move the price this much? The limit is about 10% a day. */
const possible = (r: number, k = 1) => r >= 0.945 * 0.9 ** k && r <= 1.136 * 1.1 ** k;

/**
 * The NSE limits a share to about 10% a day, so a bigger move is either a
 * bonus issue or split, or a bad price. The next five closes decide:
 *  - nearer the old level: a bad price, so it is ignored
 *  - nearer the new level: a split, so earlier prices are scaled
 *  - not enough closes yet: `unsure` gives the day, and there is no signal
 * After missed trading days a large move can be real. If it is recent, that is
 * `unsure` too; once three months old it is taken as real.
 * A 1-for-10 bonus (9%) is too small to tell from an ordinary bad day.
 */
export function adjustNse(s: Series): Series & { unsure?: number } {
  const c = [...s.close];
  const n = c.length;
  const jumps: { i: number; r: number }[] = [];
  let unsure: number | undefined;
  for (let i = 1; i < n; i++) {
    const old = c[i - 1];
    const fresh = c[i];
    const r = fresh / old;
    if (possible(r)) continue;
    const k = sessions(s.t[i - 1], s.t[i]);
    if (k > 5) continue; // a long suspension: any price can follow
    const nearerOld = (x: number) => Math.abs(Math.log(x / old)) < Math.abs(Math.log(x / fresh));
    // Straight back by another impossible move: a bad price, no need to wait.
    const bounced = i + 1 < n && !possible(c[i + 1] / fresh) && nearerOld(c[i + 1]);
    const next = c.slice(i + 1, i + 1 + SETTLE_BARS).sort((a, b) => a - b);
    if (bounced || (next.length === SETTLE_BARS && nearerOld(next[SETTLE_BARS >> 1]))) {
      for (let j = i; j < n && !nearerOld(s.close[j]); j++) c[j] = old;
    } else if (possible(r, k)) {
      if (n - i <= CHECK_BARS) unsure = s.t[i];
    } else if (next.length < SETTLE_BARS) unsure = s.t[i];
    else jumps.push({ i, r });
  }
  for (const { i, r } of jumps) for (let j = 0; j < i; j++) c[j] *= r;
  return { ...s, close: c, unsure };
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
  marketLast = 0, // newest price date of any stock in this market
): Snapshot {
  const checked: Series & { unsure?: number } = id.market === "nse" ? adjustNse(raw) : raw;
  const s = afterSplit(checked);
  const n = s.t.length;
  const last = n ? s.t[n - 1] : null;
  const base = { ...id, phase: null, score: null, up: null, since: last ?? now, price: n ? s.close[n - 1] : null, asOf: last };
  if (last == null) return { ...base, problem: "No prices received yet." };
  const trouble = troubled(id.market, id.symbol);
  if (trouble?.suspended) return { ...base, problem: `${trouble.why}. You can't buy or sell it on the exchange, so there is no signal. Checked ${CHECKED}.` };
  if (now - last > (STOCK_MAX_AGE_DAYS + 1) * DAY) {
    if (now - marketLast <= (STOCK_MAX_AGE_DAYS + 1) * DAY) {
      return { ...base, problem: `No new price since ${day(last)}, while other stocks here are up to date. It may be suspended or rarely traded, so no signal is given.` };
    }
    return { ...base, problem: `Prices stopped on ${day(last)}. The nightly job isn't sending new ones, so no signal is given.` };
  }
  if (checked.unsure) {
    return { ...base, problem: `The price jumped on ${day(checked.unsure)} by more than the NSE allows in a day. It may be a bonus issue, a split or a wrong price, so there is no signal until that is clear. If you own it, check your share count with your broker.` };
  }
  if (n < STOCK_MIN_BARS) return { ...base, problem: `Only ${n} days of ${n < raw.t.length ? "prices since a split-sized jump" : "prices so far"}; ${STOCK_MIN_BARS} are needed for a signal.` };
  const { days } = analyse(s, { params: { minHistory: 60 } });
  const d = days[n - 1];
  if (!d.phase) return { ...base, problem: "Not enough price history for a signal." };
  if (trouble && PHASES[d.phase].side === "buy") {
    return { ...base, problem: `${trouble.why}. By price alone it looks like a buy, but a low price isn't a bargain here, so the signal is held back. Checked ${CHECKED}.` };
  }
  return { ...base, ...(trouble ? { caution: `${trouble.why}. Checked ${CHECKED}.` } : {}), phase: d.phase, score: d.score, up: d.up, since: phaseStart(s.t, days), moves: moves(s.t, days), cutSince: cutSince(s.t, days), test: testStock(id.market, s, days) };
}

/** Where the price sits against its highest daily close. */
export function highLine(price: number, top: { price: number; t: number }) {
  const below = Math.round((1 - price / top.price) * 100);
  return below < 1 ? "At or within 1% of its highest daily close" : `${below}% below its highest daily close (${day(top.t)})`;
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
            ...(x.caution ? [x.caution] : []),
            ph.why,
            `Cycle score ${Math.round(score)} of 100 (0 is cheapest)`,
            `Trend is ${x.up ? "positive" : "negative"}: price is ${x.up ? "above" : "below"} its 100-day average`,
            ...extra,
            ...(x.turnover === undefined ? [] : [x.turnover === 0 ? "On most recent days nobody traded this share" : `About ${x.currency} ${Math.round(x.turnover).toLocaleString("en-US")} of it trades on a typical day`]),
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
