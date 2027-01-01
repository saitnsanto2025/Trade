import { COINS } from "./assets";
import type { Series } from "./engine";

/*
 * Free, keyless, documented data feeds:
 *  - prices:   Binance market-data host, or Coinbase Exchange if it fails
 *  - on-chain: Coin Metrics community API; blockchain.com fills Bitcoin's
 *              MVRV and market value if Coin Metrics is behind
 */

export const DAY = 86_400_000;
type Coin = (typeof COINS)[number];
type Num = number | null;
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }; // v in quote currency
export type Chain = Map<number, { price: Num; mvrv: Num; mcap: Num; issuance: Num; addresses: Num }>;

export async function getJson(url: string): Promise<unknown> {
  let err: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      err = new Error(`HTTP ${r.status} from ${new URL(url).host}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) {
      err = e;
    }
    await new Promise((f) => setTimeout(f, 1000 * (i + 1)));
  }
  throw err;
}

const num = (x: unknown): Num => {
  if (x == null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

export async function binanceDaily(symbol: string, since: number): Promise<Bar[]> {
  const out: Bar[] = [];
  let start = since;
  for (let page = 0; page < 12; page++) {
    const rows = (await getJson(
      `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=1d&limit=1000&startTime=${start}`,
    )) as [number, string, string, string, string, string, number, string][];
    for (const r of rows) out.push({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[7] });
    if (rows.length < 1000) break;
    start = rows[rows.length - 1][0] + DAY;
  }
  if (!out.length) throw new Error(`Binance returned no ${symbol} prices`);
  return out;
}

export async function coinbaseDaily(product: string, since: number, now: number): Promise<Bar[]> {
  const byDay = new Map<number, Bar>();
  for (let start = Math.floor(since / DAY) * DAY; start < now; start += 300 * DAY) {
    const end = Math.min(start + 299 * DAY, now);
    const rows = (await getJson(
      `https://api.exchange.coinbase.com/products/${product}/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}`,
    )) as [number, number, number, number, number, number][];
    for (const [t, l, h, o, c, v] of rows) byDay.set(t * 1000, { t: t * 1000, o, h, l, c, v: v * c });
  }
  if (!byDay.size) throw new Error(`Coinbase returned no ${product} prices`);
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

/** Crypto Fear & Greed Index from Alternative.me: 0 is extreme fear, 100 extreme greed. Free, with credit shown beside it. */
export async function fearGreed(): Promise<{ value: number; label: string; t: number }> {
  const body = (await getJson("https://api.alternative.me/fng/?limit=1")) as { data?: { value?: unknown; value_classification?: unknown; timestamp?: unknown }[] };
  const x = body.data?.[0];
  const value = num(x?.value), sec = num(x?.timestamp);
  if (value == null || sec == null || value < 0 || value > 100) throw new Error("unexpected reply");
  return { value, label: String(x?.value_classification ?? ""), t: sec * 1000 };
}

export async function prices(coin: Coin, now: number): Promise<{ bars: Bar[]; source: string }> {
  // Four years to rank against, a year for averages, and spare days.
  const since = now - 2400 * DAY;
  try {
    return { bars: await binanceDaily(coin.symbol, coin.id === "btc" ? Date.UTC(2017, 7, 17) : since), source: "Binance" };
  } catch {
    return { bars: await coinbaseDaily(coin.coinbase, since, now), source: "Coinbase" };
  }
}

/** Coin Metrics has no free on-chain data for Solana. */
export async function onChain(id: Coin["id"]): Promise<Chain> {
  const out: Chain = new Map();
  if (id === "sol") return out;
  let url: string | undefined =
    `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=${id}` +
    `&metrics=PriceUSD,CapMVRVCur,CapMrktCurUSD,IssTotUSD,AdrActCnt&frequency=1d&page_size=10000` +
    `&start_time=2011-01-01&ignore_unsupported_errors=true&ignore_forbidden_errors=true`;
  for (let page = 0; url && page < 5; page++) {
    const body = (await getJson(url)) as { data?: Record<string, string>[]; next_page_url?: string };
    for (const r of body.data ?? []) {
      out.set(Math.floor(Date.parse(r.time) / DAY) * DAY, {
        price: num(r.PriceUSD), mvrv: num(r.CapMVRVCur), mcap: num(r.CapMrktCurUSD),
        issuance: num(r.IssTotUSD), addresses: num(r.AdrActCnt),
      });
    }
    url = body.next_page_url;
  }
  return out;
}

export async function blockchainChart(name: "mvrv" | "market-cap"): Promise<Map<number, number>> {
  const body = (await getJson(
    `https://api.blockchain.info/charts/${name}?timespan=2years&sampled=false&format=json`,
  )) as { values?: { x: number; y: number }[] };
  return new Map((body.values ?? []).map((p) => [Math.floor((p.x * 1000) / DAY) * DAY, p.y]));
}

/** Bitcoin's new supply per day, from the fixed halving schedule. */
export function btcIssuance(t: number) {
  const halvings = [Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9), Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 20), Date.UTC(2028, 3, 15)];
  return (144 * 50) / 2 ** halvings.filter((h) => t >= h).length;
}

/** On-chain figures arrive a day late, so the last known one is used for up to three days. */
export function carry(x: Num[], limit = 3): Num[] {
  let last: Num = null;
  let age = Infinity;
  return x.map((v) => {
    if (v != null) { last = v; age = 0; return v; }
    age++;
    return age <= limit ? last : null;
  });
}

/** Joins prices and on-chain data into one daily series of closed days only. */
export function assemble(
  coin: Coin, bars: Bar[], chain: Chain, now: number,
  fill?: { mvrv: Map<number, number>; mcap: Map<number, number> },
): Series {
  const today = Math.floor(now / DAY) * DAY;
  const closed = bars.filter((b) => b.t < today && b.c > 0);
  const first = closed[0]?.t ?? today;
  const early = [...chain].filter(([t, r]) => t < first && r.price).sort((a, b) => a[0] - b[0]);
  const t = [...early.map(([d]) => d), ...closed.map((b) => b.t)];
  const close = [...early.map(([, r]) => r.price!), ...closed.map((b) => b.c)];
  const s: Series = { t, close, volume: [...early.map(() => null), ...closed.map((b) => b.v)] };
  if (chain.size || fill) {
    s.mvrv = carry(t.map((d) => chain.get(d)?.mvrv ?? fill?.mvrv.get(d) ?? null));
    s.mcap = carry(t.map((d) => chain.get(d)?.mcap ?? fill?.mcap.get(d) ?? null));
    s.addresses = carry(t.map((d) => chain.get(d)?.addresses ?? null));
  }
  if (coin.id === "btc") s.issuance = t.map((d, i) => chain.get(d)?.issuance ?? btcIssuance(d) * close[i]);
  return s;
}
