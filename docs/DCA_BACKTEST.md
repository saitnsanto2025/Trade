# DCA cycle signals: rules and backtest

One engine (`lib/cycle/engine.ts`) produces the live signals and the backtest.

## The rules

**Score, 0 (cheap) to 100 (expensive).** Each indicator is ranked against its own last four years, then averaged. ETH, SOL and AAVE use half their own score and half Bitcoin's.

**Trend.** Positive when the price is above its 20-week (140-day) average.

| Phase | When | Each week |
| --- | --- | --- |
| Strategic DCA buys | Trend negative, score 25 or less | Invest the week's saving plus 10% of the cash reserve |
| Lump sum on positive trend | Trend turned positive in the last 14 days, score under 60 | Invest the week's saving plus half the reserve |
| DCA | Trend positive, score 45 or less | Invest the week's saving plus 10% of the reserve |
| DCA, manage expectations | Trend positive, score 45 to 60 | Invest half the week's saving |
| Hold (small caps only on the chart) | Trend positive, score 60 to 80 | No new buys |
| Strategic DCA sells | Score 80 or more | Sell 5% of the holding |
| Cut all positions | Trend turned negative in the last 14 days, score 25 to 80 | Sell everything |
| Stay out | Trend negative, score 25 to 80 | Save cash |

## Where the valuation sheet's indicators come from

| Indicator | Live source |
| --- | --- |
| MVRV Z-Score, Net Unrealized Profit/Loss | Calculated from Coin Metrics; blockchain.com fills in for Bitcoin |
| Puell Multiple | Calculated from Coin Metrics, or the fixed halving schedule |
| SH-MVRV | **Estimate**: price against its 155-day volume-weighted average |
| Active Address | Calculated from Coin Metrics |
| VWAP (90), Mayer Multiple, Days Higher, Power Law | Calculated from Binance prices (Coinbase as backup) |
| Willy Woo Macro Oscillator, RHODL, Sentix | No free data feed. Open the link and record a reading; it is shown as a second opinion and does not change the signal |

The chart sites themselves are linked, not scraped. Coin Metrics has no free on-chain data for Solana, so SOL uses price indicators plus Bitcoin's score. Coin Metrics' community data is licensed for non-commercial use (CC BY-NC 4.0).

## How it was tested

- Binance daily prices to 19 December 2026, checked against Coin Metrics (median difference under 0.2%).
- On-chain data to 23 May 2026. After that date the test used price indicators only.
- 100 saved each week. Orders fill at the next day's close, less 0.2%.
- The trend average and the blend with Bitcoin were chosen on data before 2022. 2022 to 2026 was then used to judge them. An early look at how phases behaved did cover all years, so the test years were not perfectly untouched.

### 2022 to 2026: value of each 1.00 saved

| | Plan | Buy every week | Same cash share, no timing | Worst fall: plan / weekly / same share | Going short |
| --- | --- | --- | --- | --- | --- |
| BTC | 1.08 | 1.10 | 1.08 | 33% / 67% / 33% | 0.85 |
| ETH | 0.95 | 0.72 | 1.00 | 41% / 74% / 30% | 0.89 |
| SOL | 1.89 | 1.15 | 1.20 | 61% / 95% / 53% | 0.18 |
| AAVE | 1.25 | 0.91 | 1.17 | 48% / 84% / 41% | 0.34 |

"Going short" is what 1.00 became by shorting whenever the plan says sell or stay out, before funding fees.

### Earlier years (used to choose the rules)

| | Plan | Buy every week |
| --- | --- | --- |
| BTC 2013 to 2017 | 10.0 | 66.9 |
| BTC 2018 to 2021 | 6.0 | 4.9 |
| ETH 2017 to 2021 | 14.8 | 26.9 |

### Robustness

- Starting in any month from January 2022 to December 2024, the plan returned more than weekly buying in 22 of 36 starts for BTC and 36 of 36 for the others. Those starts overlap heavily, so they are not 36 separate tests.
- Without any on-chain data: BTC 1.08, ETH 0.97, SOL 1.96, AAVE 1.01.
- With costs doubled: BTC 1.07, ETH 0.94, SOL 1.86, AAVE 1.23.

## What this does and doesn't show

- The plan falls much less than weekly buying, but much of that comes from holding more cash.
- The timing itself helped clearly on SOL, slightly on AAVE, made no difference on BTC and slightly hurt on ETH.
- In a long bull run it earns far less than buying every week.
- The test covers one bear market and one bull market. That is very little evidence for a four-year cycle.
- **The rules were not tested on US or NSE stocks.** Those signals say so.

## Rerun it

```bash
node scripts/backtest.mjs <data folder>
```

The file format is described at the top of the script.
