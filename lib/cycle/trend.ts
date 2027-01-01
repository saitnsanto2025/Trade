/*
 * Five textbook trend votes, +1 up or -1 down, for a second opinion. Signals
 * use the 100-day average alone: averaging the five was tested and did not
 * clearly beat it (docs/TREND_TEST.md). Each day uses closes up to that day.
 */
export const VOTES = ["Above its 100-day average", "21-day average above 55-day", "Higher than 90 days ago", "MACD above its signal line", "Last broke out of its 50-day range upwards"] as const;

const ema = (x: number[], n: number) => {
  let e: number | null = null;
  return x.map((v) => (e = e == null ? v : e + (2 / (n + 1)) * (v - e)));
};
const sign = (up: boolean) => (up ? 1 : -1);

export function votes(c: number[]): (number[] | null)[] {
  const a = ema(c, 21), b = ema(c, 55), f = ema(c, 12), g = ema(c, 26);
  const macd = f.map((v, i) => v - g[i]), signal = ema(macd, 9);
  let broke = 0; // 0 until the first break either way
  return c.map((v, i) => {
    if (i >= 50) {
      const w = c.slice(i - 50, i);
      if (v > Math.max(...w)) broke = 1;
      else if (v < Math.min(...w)) broke = -1;
    }
    if (i < 100) return null;
    const mean = c.slice(i - 99, i + 1).reduce((x, y) => x + y, 0) / 100;
    return [sign(v > mean), sign(a[i] > b[i]), sign(v > c[i - 90]), sign(macd[i] > signal[i]), broke];
  });
}
