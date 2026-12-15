export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

export function rsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

export function atrPct(c: Candle[], period = 14): number | null {
  if (c.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < c.length; i++) {
    const prev = c[i - 1].c;
    trs.push(Math.max(c[i].h - c[i].l, Math.abs(c[i].h - prev), Math.abs(c[i].l - prev)));
  }
  const recent = trs.slice(-period);
  const atr = recent.reduce((a, b) => a + b, 0) / recent.length;
  return (atr / c[c.length - 1].c) * 100;
}

/** Annualised volatility of close-to-close returns, given bars per year. */
export function volatilityPct(c: Candle[], barsPerYear: number): number | null {
  if (c.length < 10) return null;
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i].c / c[i - 1].c));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const varr = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varr * barsPerYear) * 100;
}

export function trendLabel(c: Candle[]): { label: string; tone: "up" | "down" | "flat" } | null {
  if (c.length < 50) return null;
  const closes = c.map((x) => x.c);
  const s20 = sma(closes, 20).at(-1)!;
  const s50 = sma(closes, 50).at(-1)!;
  const last = closes.at(-1)!;
  if (last > s20 && s20 > s50) return { label: "Uptrend", tone: "up" };
  if (last < s20 && s20 < s50) return { label: "Downtrend", tone: "down" };
  return { label: "Range-bound", tone: "flat" };
}

/** Merges bars into larger buckets (e.g. 5m → 15m) to keep charts readable. */
export function aggregate(c: Candle[], bucketMs: number): Candle[] {
  const out: Candle[] = [];
  for (const x of c) {
    const t = Math.floor(x.t / bucketMs) * bucketMs;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.h = Math.max(last.h, x.h);
      last.l = Math.min(last.l, x.l);
      last.c = x.c;
      last.v += x.v;
    } else out.push({ ...x, t });
  }
  return out;
}
