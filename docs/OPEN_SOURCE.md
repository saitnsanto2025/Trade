# Open-source projects: what the platform takes from each

Reviewed on 26 December 2026. No code was copied from any of them.

| Project | Licence | Use here |
| --- | --- | --- |
| [Machine Learning for Trading](https://github.com/stefan-jansen/machine-learning-for-trading) | MIT, code may be reused with its notice | The best source of ideas: honest testing, trading costs, risk |
| [Fincept Terminal](https://github.com/Fincept-Corporation/FinceptTerminal) | AGPL-3.0: using its code here would put this platform's code under the same terms | A map of free data feeds. Do not copy its code |
| [awesome-quant](https://github.com/wilsonfreitas/awesome-quant) | No licence file; it is a list of links | A place to look for tools |

## Added

| Idea | From | On the platform |
| --- | --- | --- |
| Test a strategy against luck | Machine Learning for Trading, chapters 7 and 16 | "Skill or luck?" under the backtest; `scripts/luck.mjs` |
| Cap an order at a share of the day's trading | Machine Learning for Trading, chapter 18 | A warning on My plan and on the ticket when a US or NSE order is over 10% of a typical day |
| Fear & Greed Index | Fincept Terminal's list of feeds | "Market mood", information only. Its terms allow use with credit beside it |

## Worth testing next, with the pass mark written first

1. Fear & Greed as part of the score. It has history from February 2018.
2. Macro liquidity from FRED (Federal Reserve balance sheet, M2). Needs a free key.
3. Probability ranges for the NSE 60-day model (conformal prediction, chapter 11), so "confidence" can be checked against results.
4. A warning when live results fall outside what the backtest expects (chapter 26).

## Left out

- Deep learning and reinforcement learning models: far more data is needed than the few years stored for NSE and US stocks.
- Fincept's AI investor agents and broker trading: opinions that can't be backtested, and automatic orders on unproven signals.
- NSE data packages in these lists are for the National Stock Exchange of **India**. None has a Nairobi price feed.
