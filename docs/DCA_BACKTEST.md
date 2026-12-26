# DCA cycle signals: rules and backtest

One engine (`lib/cycle/engine.ts`) produces the live signals and the backtest.

## The rules (version 3)

**Score, 0 (cheap) to 100 (expensive).** Each indicator is ranked against its own last four years, then averaged. Net Unrealized Profit/Loss (NUPL) counts three times, the others once. Stocks and SOL have no NUPL, so theirs is a plain average. Each coin or stock uses its own numbers.

**Trend.** Positive when the price is above its 100-day average.

| Phase | When | Each week |
| --- | --- | --- |
| Strategic DCA buys | Trend negative, score 25 or less | Invest the week's saving plus 10% of the cash reserve |
| Lump sum on positive trend | Trend turned positive in the last 14 days, score under 60 | Invest the week's saving plus half the reserve |
| DCA, DCA manage expectations, Late-stage DCA | Trend positive, score up to 45, 60 and 80 | Invest the week's saving plus 10% of the reserve |
| Strategic DCA sells | Score 80 or more | Sell 5% of the holding |
| Cut all positions | Trend turned negative in the last 14 days, score 25 to 80 | Sell everything |
| Stay out | Trend negative, score 25 to 80 | Save cash. Sell anything still held from before the last cut |

**Different from the cycle chart:** the chart says "DCA small caps only" late in the rise. The plan keeps buying there.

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

- Coin Metrics' public daily data, prices and on-chain, to 24 May 2026. SOL isn't in that data, so its row is the earlier Binance result to 19 December 2026. SOL has no NUPL, so version 3 can't change it.
- 100 saved each week. Orders fill at the next day's close, less 0.2%. Averaged over all seven weekdays.

### How version 3 was chosen

Version 3 changes one thing: NUPL counts three times in the score. Everything else is version 2.

Seven ideas from the masterclass were written down with a pass mark before any result was seen: beat version 2 before 2022 **and** from 2022 on, on more than half the coins each time, without deepening the average worst fall by more than 2 points.

| Idea | Before 2022 (33 coins) | 2022 to May 2026 (45 coins) | Decision |
| --- | --- | --- | --- |
| **NUPL counts three times** | +2.2%, better on 18, worse on 12 | +1.2%, better on 27, worse on 13 | **Adopted** |
| Z-scores instead of ranks | +2.0%, 19 to 14 | +1.5%, 25 to 19 | Passed, not adopted: see below |
| Fundamental indicators count twice | -0.4%, 16 to 17 | +0.8%, 24 to 21 | Rejected |
| Take profit only near an all-time high | +1.7%, 17 to 16, falls 2.8 points deeper | -1.9%, 5 to 38 | Rejected |
| Sell 10% a week, keep 10% for the trend | -3.5%, 15 to 17 | +1.5%, 39 to 4 | Rejected |
| Spread value-zone buying over 16 weeks | -2.0%, 2 to 30 | +1.1%, 19 to 25 | Rejected |
| NUPL, z-scores and all-time high together | not run | +0.2%, 28 to 17, falls 1.7 points deeper | Rejected |

Percentages are the change in the value of each 1.00 saved. The averages use every coin, including the few with no NUPL.

Z-scores and NUPL weighting were only tested separately. Adding both would be an untested combination, so only one was taken: NUPL also did better against the no-timing yardstick after 2022.

**The gain is small and not proven.** On the coins that have NUPL it was +2.4% before 2022 (95% range -0.6% to +6.0%) and +1.3% after (-0.1% to +2.6%). Coins move together, so the true ranges are wider. Weights of 2, 4 and 6 pointed the same way. The average worst fall was about 1 to 2 points deeper. The years from 2022 had already been used to test version 2, so they are not completely fresh.

Version 2 was itself chosen from 81 trend settings and 8 plan designs on data before 2022; see this file's git history.

### 42 other coins, 2022 to May 2026, ten start dates

| | Version 3 | Version 2 | Buy every week | Same cash share, no timing (v3) |
| --- | --- | --- | --- | --- |
| Value of each 1.00 saved (geometric mean) | 0.93 | 0.92 | 0.63 | 0.91 |
| Average worst fall | 55% | 55% | 83% | 46% |
| Coins where it beat its own same-cash-share yardstick | 30 of 42 | 26 of 42 | | |

The typical coin still lost money on this plan. It lost less than buying every week.

### Before 2022: BTC, ETH and 31 other coins

| Version 3 | Version 2 | Buy every week | Same cash share, no timing (v3) |
| --- | --- | --- | --- |
| 2.54 | 2.49 | 4.26 | 2.45 |

The plan beat buying every week on 5 of 33 coins. These were mostly rising markets, and holding cash is expensive in those.

### The four coins from 2022: value of each 1.00 saved

| | Version 3 (range over weekdays) | Version 2 | Buy every week | Same cash share, no timing | Worst fall: v3 / weekly | Going short |
| --- | --- | --- | --- | --- | --- | --- |
| BTC | 1.69 (1.48 to 1.96) | 1.66 | 1.87 | 1.39 | 36% / 67% | 0.69 |
| ETH | 1.88 (1.76 to 2.05) | 1.84 | 0.97 | 1.09 | 44% / 73% | 0.55 |
| SOL (to 19 Dec 2026) | 1.32 (0.93 to 2.14) | 1.32 | 1.15 | 1.19 | 49% / 94% | 0.08 |
| AAVE | 1.38 (0.95 to 1.72) | 1.29 | 0.81 | 1.10 | 71% / 81% | 0.33 |

The day of the week alone moves AAVE and SOL by about double. That is how much of any single coin's result is luck. "Going short" is what 1.00 became by shorting whenever the plan says sell or stay out, before funding fees.

### Robustness

- Without on-chain data: BTC 1.61, ETH 1.89, SOL 1.32, AAVE 1.17.
- With costs doubled: BTC 1.65, ETH 1.84, SOL 1.29, AAVE 1.35.

## What this does and doesn't show

- Compared with buying every week, the plan has fallen much less, mostly because it holds cash.
- It has not been shown to pick better moments than chance. The luck test below gives a hint for the four coins, not proof.
- In a long bull run it can earn far less than buying every week.

## Skill or luck?

`node scripts/luck.mjs <data folder> <folder of other coins>` slides the plan's real buy and sell periods to random dates 1,000 times, moving all coins together, and counts how often random dates do at least as well.

| | Plan | Middle random run | Random did as well on return | Random fell as little |
| --- | --- | --- | --- | --- |
| BTC, ETH, SOL, AAVE, 2022 to 19 Dec 2026 | 1.62 | 1.01 | 5.4% | 0.1% |
| 27 other coins, 2022 to 23 May 2026 | 1.03 | 0.88 | 23.6% | 10.1% |
| BTC and ETH, July 2017 to 2021 | 6.79 | 3.20 | 4.7% | 22.5% |

One coin at a time from 2022: ETH 2.7%, AAVE 8.1%, BTC 18.4%, SOL 34.1%.

A usual mark for skill is under 5%. The four coins are close to it, the other coins are not. The figures flatter the plan, because the rules were chosen from many variants partly on these same years. This test uses Binance prices to a later date, so its values differ from the tables above.

## US and NSE stocks

The platform runs the same rules over each stock's own stored prices and shows the result on the US and NSE screens and on each ticket. It assumes costs of 0.1% (US) and 1.5% (NSE) per trade, and leaves out dividends. The history is short, about three and a half years at most, and only today's listed companies are included. Stocks move together, so even random signals can beat weekly buying on most of them: these tables can warn, but can't prove the rules work.

The NSE limits a share to about 10% a day, so bigger overnight falls are treated as a bonus issue or split and earlier prices are scaled. A 1-for-10 bonus is too small to detect.

## Rerun it

```bash
node scripts/backtest.mjs <data folder> [folder of other coins]
```

The file format is described at the top of the script. A coin with no file keeps its last published result.
