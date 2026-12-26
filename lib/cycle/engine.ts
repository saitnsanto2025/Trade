/*
 * DCA cycle engine.
 *
 * Turns a daily price history (plus on-chain data where it exists) into one
 * phase of the long-term market cycle, and the DCA action that goes with it:
 *
 *   strategic buy -> lump sum on positive trend -> DCA -> DCA (manage
 *   expectations) -> small caps only -> strategic sell -> cut -> stay out
 *
 * Everything at day i uses data up to and including day i, never later. The
 * backtest (scripts/backtest.ts) and the live platform run this same file.
 */

export type Series = {
  t: number[]; // day start, ms UTC, ascending
  close: number[];
  volume?: (number | null)[]; // traded value in quote currency
  mvrv?: (number | null)[]; // market cap / realised cap
  mcap?: (number | null)[];
  issuance?: (number | null)[]; // coins issued that day, in USD
  addresses?: (number | null)[]; // active addresses
};

export type IndicatorKey =
  | "mvrvz" | "nupl" | "puell" | "sthmvrv" | "address" | "vwap" | "dayshigher" | "mayer" | "powerlaw";

export type Phase =
  | "SDCA_BUY" | "LUMP_SUM" | "DCA" | "DCA_MANAGE" | "DCA_SMALLCAPS" | "SDCA_SELL" | "CUT" | "AVOID";

export type Params = {
  window: number; // days of history an indicator is ranked against (one 4-year cycle)
  minHistory: number; // days needed before any signal
  trendFast: number;
  trendSlow: number;
  flipDays: number; // how long a fresh trend change counts as fresh
  value: number; // score at or below this is the value zone
  dcaTo: number;
  manageTo: number;
  sell: number; // score at or above this is the profit-taking zone
  nupl: number; // how many times NUPL counts in the score; every other indicator counts once
};

/** Raise this when a rule changes: live tracking then starts again. */
export const RULES_VERSION = 3;

export const DEFAULTS: Params = {
  window: 1460,
  minHistory: 365,
  trendFast: 1,
  trendSlow: 100, // about 14 weeks. Chosen on pre-2022 data only; see docs/DCA_BACKTEST.md
  flipDays: 14,
  value: 25,
  dcaTo: 45,
  manageTo: 60,
  sell: 80,
  nupl: 3, // unrealised profit is what drives selling. Tested in docs/DCA_BACKTEST.md
};

type Num = number | null;
const DAY = 86_400_000;
const GENESIS = Date.UTC(2009, 0, 3);

export function sma(x: Num[], n: number): Num[] {
  const out: Num[] = new Array(x.length).fill(null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i];
    if (a != null) { sum += a; count++; }
    if (i >= n) {
      const b = x[i - n];
      if (b != null) { sum -= b; count--; }
    }
    if (i >= n - 1 && count === n) out[i] = sum / n;
  }
  return out;
}

/** Where today's value ranks within its own trailing window, 0 (lowest) to 100 (highest). */
export function trailingRank(x: Num[], window: number, min: number, from = 0): Num[] {
  return x.map((v, i) => {
    if (v == null || i < from) return null;
    let below = 0;
    let n = 0;
    for (let j = Math.max(0, i - window + 1); j < i; j++) {
      const w = x[j];
      if (w == null) continue;
      n++;
      if (w < v) below++;
      else if (w === v) below += 0.5;
    }
    return n >= min ? (100 * below) / n : null;
  });
}

function vwapRatio(s: Series, n: number): Num[] {
  if (!s.volume) return s.close.map(() => null);
  const pv = s.close.map((c, i) => (s.volume![i] ? c * s.volume![i]! : null));
  const a = sma(pv, n);
  const b = sma(s.volume.map((v) => v || null), n);
  // Quote volume weights price by value traded.
  return s.close.map((c, i) => (a[i] != null && b[i] ? c / (a[i]! / b[i]!) : null));
}

/** Distance of log price from a log-log regression on days since genesis, refitted daily on the past only. */
function powerLaw(s: Series): Num[] {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  return s.close.map((c, i) => {
    const x = Math.log((s.t[i] - GENESIS) / DAY);
    const y = Math.log(c);
    n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
    if (n < 365) return null;
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return y - ((sy - b * sx) / n + b * x);
  });
}

/** Raw indicator values. Only `bitcoin` series get the power-law corridor. */
export function rawIndicators(s: Series, bitcoin: boolean): Partial<Record<IndicatorKey, Num[]>> {
  const out: Partial<Record<IndicatorKey, Num[]>> = {};
  const m200 = sma(s.close, 200);
  out.mayer = s.close.map((c, i) => (m200[i] ? c / m200[i]! : null));
  out.dayshigher = s.close; // ranked directly: share of past days that closed below today
  if (s.volume) {
    out.vwap = vwapRatio(s, 90);
    out.sthmvrv = vwapRatio(s, 155);
  }
  if (bitcoin) out.powerlaw = powerLaw(s);
  if (s.mvrv?.some((v) => v != null)) {
    out.nupl = s.mvrv.map((v) => (v ? 1 - 1 / v : null));
    if (s.mcap) {
      let n = 0, mean = 0, m2 = 0;
      out.mvrvz = s.mvrv.map((v, i) => {
        const cap = s.mcap![i];
        if (cap != null) { n++; const d = cap - mean; mean += d / n; m2 += d * (cap - mean); }
        if (!v || cap == null || n < 200) return null;
        return (cap - cap / v) / Math.sqrt(m2 / n);
      });
    }
  }
  if (bitcoin && s.issuance?.some((v) => v != null)) {
    const y = sma(s.issuance, 365);
    out.puell = s.issuance.map((v, i) => (v != null && y[i] ? v / y[i]! : null));
  }
  if (s.addresses?.some((v) => v != null)) {
    const a = sma(s.addresses, 7);
    out.address = s.close.map((c, i) =>
      i >= 28 && a[i] && a[i - 28] ? c / s.close[i - 28] - a[i]! / a[i - 28]! : null,
    );
  }
  return out;
}

export type Day = {
  score: Num; // 0 cheap .. 100 expensive
  ranks: Partial<Record<IndicatorKey, Num>>;
  up: boolean | null;
  sinceFlip: number;
  phase: Phase | null;
};

export function phaseOf(score: number, up: boolean, sinceFlip: number, p: Params): Phase {
  if (up) {
    if (score >= p.sell) return "SDCA_SELL";
    if (sinceFlip < p.flipDays && score < p.manageTo) return "LUMP_SUM";
    if (score <= p.dcaTo) return "DCA";
    if (score <= p.manageTo) return "DCA_MANAGE";
    return "DCA_SMALLCAPS";
  }
  if (score <= p.value) return "SDCA_BUY";
  if (score >= p.sell) return "SDCA_SELL";
  return sinceFlip < p.flipDays ? "CUT" : "AVOID";
}

/** Runs the whole history. `market` is an optional second score averaged in by day (not used by the live rules). */
export function analyse(
  s: Series,
  opts: { bitcoin?: boolean; params?: Partial<Params>; market?: Map<number, number>; only?: IndicatorKey[]; tail?: number } = {},
): { days: Day[]; raw: Partial<Record<IndicatorKey, Num[]>> } {
  const p = { ...DEFAULTS, ...opts.params };
  const raw = rawIndicators(s, !!opts.bitcoin);
  // `tail` skips scoring old days when only recent ones are needed (live use).
  const from = opts.tail ? Math.max(0, s.t.length - opts.tail) : 0;
  const keys = (Object.keys(raw) as IndicatorKey[]).filter((k) => !opts.only || opts.only.includes(k));
  const ranks = Object.fromEntries(keys.map((k) => [k, trailingRank(raw[k]!, p.window, p.minHistory, from)])) as Record<string, Num[]>;
  const fast = sma(s.close, p.trendFast);
  const slow = sma(s.close, p.trendSlow);
  let up: boolean | null = null;
  let flip = -Infinity;
  const days = s.t.map((t, i): Day => {
    const r: Partial<Record<IndicatorKey, Num>> = {};
    let sum = 0, n = 0;
    for (const k of keys) {
      const v = ranks[k][i];
      r[k] = v;
      if (v != null) { const w = k === "nupl" ? p.nupl : 1; sum += w * v; n += w; }
    }
    let score: Num = n ? sum / n : null;
    const m = opts.market?.get(t);
    if (score != null && m != null) score = (score + m) / 2;
    if (fast[i] != null && slow[i] != null) {
      const now = fast[i]! > slow[i]!;
      if (up !== null && now !== up) flip = i;
      up = now;
    }
    return {
      score, ranks: r, up, sinceFlip: i - flip,
      phase: score != null && up !== null ? phaseOf(score, up, i - flip, p) : null,
    };
  });
  return { days, raw };
}
