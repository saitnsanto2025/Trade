# Masterclass lessons: what the platform does with each

A lesson idea changes a signal only after it passes a test whose pass mark was written down first. Results are in [DCA_BACKTEST.md](DCA_BACKTEST.md). Add new lessons here in the same way.

## Lesson 34: rate of distribution

| Idea | On the platform |
| --- | --- |
| Unrealised profit (NUPL) drives tops and should resist alpha decay | **Added in version 3**: NUPL counts three times in the score |
| Indicators decay, so adjust their range | Already there: each indicator is ranked against its own last four years, so old peaks drop out |
| Scale out, don't try to hit the top | Already there: sells 5% a week in the expensive zone |
| All-time highs are good places to sell | Tested as a selling condition and rejected. The distance from the high is **now shown** in each coin's reasons |
| 90% of sales on valuation, 10% on trend | Tested with faster selling and rejected. The trend cut already sells whatever valuation has not |
| Social euphoria | **Shown**: the free Fear & Greed Index, for information. Not tested, so it changes no signal |
| Macro liquidity | Not built. Correction: a free feed does exist (FRED, needs a free key), so it can be tested. See [OPEN_SOURCE.md](OPEN_SOURCE.md) |

## Lesson 35: long-term summary

| Idea | On the platform |
| --- | --- |
| SDCA in the value zone, lump sum on a positive trend, DCA, sell, cut, stay out | Already there: these are the platform's phases |
| Don't DCA on the way down | Already there: "Stay out" |
| Smaller coins late in the cycle | Not done: only BTC, ETH, SOL and AAVE are tracked |
| Combine indicators with z-scores | Passed on its own, but not combined with the NUPL change. The best candidate for the next version |
| Prefer fundamental indicators | Tested at double weight and rejected |
| Value zone lasts about 114 days | Tested as a 16-week buying pace and rejected |
| Sharpe, Sortino, Omega for choosing assets | **Added**: "Return for risk" table. Omega is also shown without the ten best days, because extreme gains can bias it |
| Light leverage in the value zone | Not built. It adds the risk of liquidation, and the tests show no proven timing edge to justify it |

## Not affected

Deriv signals come from the `mt5` bot. US and NSE stocks have no NUPL, so their scores are unchanged.

## Market mood and macro liquidity: tested and rejected

Fear & Greed, the Fed balance sheet and US money supply were each added to the crypto score on 26 December 2026, with the pass mark fixed first. None passed, so none changes a signal. Results are in [NEXT_TEST.md](NEXT_TEST.md).
