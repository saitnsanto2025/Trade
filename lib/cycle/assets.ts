import type { IndicatorKey, Phase } from "./engine";

/** The only crypto coins the platform tracks. */
export const COINS = [
  { id: "btc", symbol: "BTCUSDT", name: "Bitcoin", coinbase: "BTC-USD" },
  { id: "eth", symbol: "ETHUSDT", name: "Ethereum", coinbase: "ETH-USD" },
  { id: "sol", symbol: "SOLUSDT", name: "Solana", coinbase: "SOL-USD" },
  { id: "aave", symbol: "AAVEUSDT", name: "Aave", coinbase: "AAVE-USD" },
] as const;

const COIN_SYMBOLS = new Set<string>(COINS.map((c) => c.symbol));

/** Crypto is limited to COINS. A lower-case NSE name is a data file sent by mistake, not a ticker. */
export function tracked(market: string, symbol: string) {
  if (market === "nse") return symbol === symbol.toUpperCase();
  return market !== "crypto" || COIN_SYMBOLS.has(symbol);
}

export type Category = "Fundamental" | "Sentiment" | "Technical";

/** The indicators from the valuation sheet that are calculated automatically, with the sheet's own links. */
export const INDICATORS: Record<IndicatorKey, { name: string; category: Category; url: string; how: string }> = {
  mvrvz: { name: "MVRV Z-Score", category: "Fundamental", url: "https://www.lookintobitcoin.com/charts/mvrv-zscore/", how: "Market value less realised value, in standard deviations" },
  nupl: { name: "Net Unrealized Profit/Loss", category: "Fundamental", url: "https://www.lookintobitcoin.com/charts/relative-unrealized-profit--loss/", how: "Share of market value that is unrealised profit" },
  puell: { name: "Puell Multiple", category: "Fundamental", url: "https://www.lookintobitcoin.com/charts/puell-multiple/", how: "Value mined today against its one-year average" },
  sthmvrv: { name: "Short-term holder MVRV (estimate)", category: "Fundamental", url: "https://charts.checkonchain.com/btconchain/unrealised/sthmvrv_indicator/sthmvrv_indicator_light.html", how: "Price against the 155-day volume-weighted average, standing in for short-term holders' cost" },
  address: { name: "Active addresses", category: "Sentiment", url: "https://www.tradingview.com/script/mk1DWVtd-Active-Addresses/", how: "28-day price change against 28-day change in active addresses" },
  vwap: { name: "VWAP ratio (90 days)", category: "Technical", url: "https://charts.woobull.com/bitcoin-vwap-ratio/", how: "Price against the 90-day volume-weighted average" },
  dayshigher: { name: "Days higher than current price", category: "Technical", url: "https://buybitcoinworldwide.com/stats/days-higher-than-current/", how: "Share of the last four years that closed below today's price" },
  mayer: { name: "Mayer Multiple", category: "Technical", url: "https://charts.woobull.com/bitcoin-mayer-multiple/", how: "Price against its 200-day average" },
  powerlaw: { name: "Power law corridor", category: "Technical", url: "https://www.tradingview.com/chart/?symbol=INDEX%3ABTCUSD", how: "Distance from Bitcoin's long-run growth curve" },
};

/** Indicators from the sheet with no free data feed: opened from the link and recorded by hand. */
export const MANUAL = [
  { key: "bmo", name: "Willy Woo Macro Oscillator", url: "https://woocharts.com/bitcoin-macro-oscillator/" },
  { key: "rhodl", name: "RHODL Ratio", url: "https://www.lookintobitcoin.com/charts/rhodl-ratio/" },
  { key: "sentix", name: "Sentix BTC Sentiment", url: "https://www.crypto-sentiment.com/bitcoin-sentiment" },
] as const;

/** The sheet's seven-step scale, cheap to expensive. */
export const SCALE = ["High Value", "Value", "Value/Neutral", "Neutral", "Low Value/Neutral", "Low Value", "No Value"] as const;

export function scaleLabel(rank: number) {
  return SCALE[Math.min(6, Math.max(0, Math.floor((rank / 100) * 7)))];
}
export function scaleScore(label: string) {
  const i = (SCALE as readonly string[]).indexOf(label);
  return i < 0 ? null : (i / 6) * 100;
}

export type Bias = "long" | "hold" | "out";

export const PHASES: Record<Phase, { name: string; action: string; side: "buy" | "sell" | "neutral"; bias: Bias; plan: string; why: string }> = {
  SDCA_BUY: { name: "Strategic DCA buys", action: "BUY", side: "buy", bias: "long", plan: "Each week, invest that week's saving plus 10% of your cash reserve", why: "Price is in the value zone while the trend is still down" },
  LUMP_SUM: { name: "Lump sum on positive trend", action: "BUY", side: "buy", bias: "long", plan: "Invest that week's saving plus half of your cash reserve", why: "The trend has just turned positive" },
  DCA: { name: "DCA", action: "BUY", side: "buy", bias: "long", plan: "Each week, invest that week's saving plus 10% of your cash reserve", why: "Positive trend and still good value" },
  DCA_MANAGE: { name: "DCA, manage expectations", action: "BUY", side: "buy", bias: "long", plan: "Each week, invest that week's saving plus 10% of your cash reserve", why: "Positive trend, but no longer cheap" },
  DCA_SMALLCAPS: { name: "Late-stage DCA", action: "BUY", side: "buy", bias: "long", plan: "Each week, invest that week's saving plus 10% of your cash reserve", why: "The trend is still positive, but it is getting expensive: gains may be smaller from here" },
  SDCA_SELL: { name: "Strategic DCA sells", action: "SELL", side: "sell", bias: "out", plan: "Sell 5% of your holding each week", why: "Price is in the expensive zone" },
  CUT: { name: "Cut all positions", action: "SELL", side: "sell", bias: "out", plan: "Sell the whole position and keep the cash as your reserve", why: "The trend has just turned negative, away from the value zone" },
  AVOID: { name: "Stay out, build cash", action: "AVOID", side: "sell", bias: "out", plan: "Buy nothing. Keep saving cash for the next value zone", why: "Negative trend and not yet cheap" },
};
