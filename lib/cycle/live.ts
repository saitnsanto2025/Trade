import type { COINS } from "./assets";
import { getJson, type Bar } from "./sources";

export type { Bar };
type Coin = (typeof COINS)[number];
const MIN = 60_000, DAY = 86_400_000;

/** Candle size and window for each timeframe shorter than a year. Coinbase has no 4-hour candles, so it uses 6. */
export const LIVE: Record<string, { step: number; binance: string; coinbase: number; window: number }> = {
  "4h": { step: 5 * MIN, binance: "5m", coinbase: 300, window: DAY / 6 },
  "1d": { step: 15 * MIN, binance: "15m", coinbase: 900, window: DAY },
  "1w": { step: 60 * MIN, binance: "1h", coinbase: 3600, window: 7 * DAY },
  "1m": { step: 240 * MIN, binance: "4h", coinbase: 21600, window: 31 * DAY },
};
const WARMUP = 60; // bars before the window, so the 50-bar average covers all of it

export async function liveCandles(coin: Coin, timeframe: string, now: number): Promise<{ candles: Bar[]; lead: number; source: string }> {
  const p = LIVE[timeframe], from = now - p.window;
  let candles: Bar[], source = "Binance";
  try {
    const limit = Math.ceil(p.window / p.step) + WARMUP;
    const rows = (await getJson(`https://data-api.binance.vision/api/v3/klines?symbol=${coin.symbol}&interval=${p.binance}&limit=${limit}`)) as [number, string, string, string, string, string, number, string][];
    candles = rows.map((r) => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[7] }));
    if (candles.length < 2 || now - candles[candles.length - 1].t > 3 * p.step) throw new Error("Binance prices are out of date");
  } catch {
    source = "Coinbase";
    const size = p.coinbase * 1000;
    const start = Math.max(from - WARMUP * size, now - 299 * size);
    const rows = (await getJson(`https://api.exchange.coinbase.com/products/${coin.coinbase}/candles?granularity=${p.coinbase}&start=${new Date(start).toISOString()}&end=${new Date(now).toISOString()}`)) as [number, number, number, number, number, number][];
    candles = rows.map(([t, l, h, o, c, v]) => ({ t: t * 1000, o, h, l, c, v: v * c })).sort((a, b) => a.t - b.t);
    if (candles.length < 2 || now - candles[candles.length - 1].t > 6 * size) throw new Error("Coinbase prices are out of date");
  }
  const i = candles.findIndex((c) => c.t >= from);
  return { candles, lead: Math.max(0, i), source };
}
