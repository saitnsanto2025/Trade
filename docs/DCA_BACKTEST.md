# DCA cycle signals: rules and backtest

One engine (`lib/cycle/engine.ts`) produces the live signals and the backtest.

## The rules (version 2)

**Score, 0 (cheap) to 100 (expensive).** Each indicator is ranked against its own last four years, then averaged. Each coin or stock uses its own numbers.

**Trend.** Positive when the price is above its 100-day average.

| Phase | When | Each week |
| --- | --- | --- |
| Strategic DCA buys | Trend negative, score 25 or less | Invest the week's saving plus 10% of the cash reserve |
| Lump sum on positive trend | Trend turned positive in the last 14 days, score under 60 | Invest the week's saving plus half the reserve |
| DCA, DCA manage expectations, Late-stage DCA | Trend positive, score up to 45, 60 and 80 | Invest the week's saving plus 10% of the reserve |
| Strategic DCA sells | Score 80 or more | Sell 5% of the holding |
| Cut all positions | Trend turned negative in the last 14 days, score 25 to 80 | Sell everything |
| Stay out | Trend negative, score 25 to 80 | Save cash. Sell anything still held from before the last cut |

**Different from the cycle chart:** the chart says "DCA small caps only" late in the rise. Version 2 keeps buying there.

## Where the valuation sheet's indicators come from

| Indicator | Live source |
| --- | --- |
| MVRV Z-Score, Net Unrealized Profit/Loss | Calculated from Coin Metrics; blockchain.com fills in for Bitcoin |
| Puell Multiple | Calculated from Coin Metrics, or the fixed halving schedule |
| SH-MVRV | **Estimate**: price against its 155-day volume-weighted average |
| Active Address | Calculated from Coin Metrics |
| VWAP (90), Mayer Multiple, Days Higher, Power Law | Calculated from Binance prices (Coinbase as backup) |
| Willy Woo Macro Oscillator, RHODL, Sentix | No free data feed. Open the link and record a reading; it is shown as a second opinion and does not change the signal |

The chart sites themselves are linked, not scraped. Coin Metrics has no free on-chain data for Solana, so SOL uses price indicators only. Coin Metrics' community data is licensed for non-commercial use (CC BY-NC 4.0).

## How it was tested

- Binance daily prices to 19 December 2026, checked against Coin Metrics (median difference under 0.2%).
- On-chain data to 23 May 2026. After that date the test used price indicators only.
- 100 saved each week. Orders fill at the next day's close, less 0.2%.
### How version 2 was chosen

1. Version 1 was checked on 27 other coins before 2022. Its timing was slightly worse than holding the same share of cash with no timing.
2. 81 trend settings and 8 plan designs were compared, using only data before 2022 (BTC, ETH and the 27 coins).
3. Two finalists and version 1 were then run once on 2022 to 2026, with orders on Saturdays. The rule set beforehand: replace version 1 only if a finalist does better on the 27 coins.

The four coins' 2022 to 2026 results had already been seen for version 1, so they are not a clean test of version 2. The 27 coins are the fairer evidence.

A later review found that the result depends on the weekday orders fall on. Everything below is therefore averaged over all seven weekdays. Version 2 still came out ahead of version 1 on the 27 coins, by less.

### 27 other coins, 2022 to May 2026, ten start dates, seven weekdays

| | Version 2 | Version 1 | Buy every week | Same cash share, no timing (v2) |
| --- | --- | --- | --- | --- |
| Value of each 1.00 saved (geometric mean) | 0.98 | 0.97 | 0.77 | 0.99 |
| Average worst fall | 51% | 37% | 79% | 41% |
| Coins where it beat its own same-cash-share yardstick | 15 of 27 | about 10 of 27 | | |

**That is no proven timing edge.** Version 2 also falls further than version 1, because it is invested more of the time.

### Before 2022: BTC, ETH and the 19 other coins with enough history (used to choose the rules)

| Version 2 | Buy every week | Same cash share, no timing |
| --- | --- | --- |
| 2.69 | 4.89 | 2.48 |

The plan beat buying every week on 1 of 21 coins. These were mostly rising markets, and holding cash is expensive in those.

### The four coins, 2022 to 2026: value of each 1.00 saved

| | Version 2 (range over weekdays) | Buy every week | Same cash share, no timing | Worst fall: v2 / weekly | Going short |
| --- | --- | --- | --- | --- | --- |
| BTC | 1.40 (1.31 to 1.53) | 1.10 | 1.09 | 34% / 67% | 0.88 |
| ETH | 1.91 (1.67 to 2.22) | 0.72 | 0.98 | 44% / 73% | 0.32 |
| SOL | 1.32 (0.93 to 2.14) | 1.15 | 1.19 | 49% / 94% | 0.08 |
| AAVE | 1.76 (1.01 to 2.36) | 0.91 | 1.19 | 66% / 84% | 0.21 |

Changing only the day of the week moves SOL and AAVE by more than double. That is how much of any single coin's result is luck. "Going short" is what 1.00 became by shorting whenever the plan says sell or stay out, before funding fees.

### Robustness

- Without on-chain data: BTC 1.40, ETH 1.96, SOL 1.32, AAVE 1.57.
- With costs doubled: BTC 1.37, ETH 1.85, SOL 1.29, AAVE 1.72.

## What this does and doesn't show

- Compared with buying every week, the plan has fallen much less, mostly because it holds cash.
- It has not been shown to pick better moments than chance.
- In a long bull run it can earn far less than buying every week.

## US and NSE stocks

The platform runs the same rules over each stock's own stored prices and shows the result on the US and NSE screens and on each ticket. It assumes costs of 0.1% (US) and 1.5% (NSE) per trade, and leaves out dividends. The history is short, about three and a half years at most, and only today's listed companies are included. Stocks move together, so even random signals can beat weekly buying on most of them: these tables can warn, but can't prove the rules work.

The NSE limits a share to about 10% a day, so bigger overnight falls are treated as a bonus issue or split and earlier prices are scaled. A 1-for-10 bonus is too small to detect.

## Rerun it

```bash
node scripts/backtest.mjs <data folder> [folder of other coins]
```

The file format is described at the top of the script.
