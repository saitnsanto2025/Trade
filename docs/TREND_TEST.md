# Test: several trend indicators instead of one

Run on 1 January 2027. The live rules (version 3) call the trend up when the price is above its 100-day average. The course suggests scoring several trend indicators +1 or -1 and averaging them.

## The votes

Textbook settings, not tuned: price above its 100-day average; 21-day above 55-day exponential average; price above its level 90 days ago; MACD (12, 26) above its 9-day signal line; last break of the 50-day closing range was upwards.

## Pass mark

In **both** periods: a higher result than version 3, better on more than half the coins, average worst fall no more than 2 points deeper, and luck no more than 1.7% (5% divided by three ideas).

**Luck:** the difference between the two plans is cut into 90-day blocks shared by all coins. Each block is randomly given to one plan or the other 10,000 times, and we count how often chance does at least as well.

The first three marks were written before any result. The luck mark is the platform's standing rule, from [NEXT_TEST.md](NEXT_TEST.md). Its form for a trend change was written after the first three results were seen, and before any luck figure.

## Results

`node scripts/trendvotes.mjs <four coins> <other coins>`, Coin Metrics data to 24 May 2026, without SOL.

| Idea | Period | Coins | Change against version 3 | Better / worse | Worst fall | Luck | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Simple average | Before 2022 | 33 | +1.3% | 17 / 16 | 0.8 points deeper | 25.3% | Fail |
| | 2022 on | 45 | +2.0% | 30 / 15 | 0.2 points shallower | 16.1% | Fail |
| In between keeps the last trend | Before 2022 | 33 | +4.1% | 13 / 20 | 1.9 points deeper | 18.6% | Fail |
| | 2022 on | 45 | -0.7% | 22 / 23 | 0.9 points deeper | 73.7% | Fail |
| 100-day average counts twice | Before 2022 | 33 | +2.1% | 21 / 12 | 0.7 points deeper | 19.4% | Fail |
| | 2022 on | 45 | +1.5% | 33 / 12 | the same | 21.2% | Fail |

**All three are rejected. The signals stay at version 3.** The third was closest: it changed direction about a quarter less often, and only missed on luck. The test is strict, so a small real gain could be missed.

## Does each vote predict the next 20 days?

Average 20-day return after an up vote less the return after a down vote, February 2018 to May 2026. The error allows for overlapping days. A gap of about twice its error would be convincing.

| Vote | BTC | ETH |
| --- | --- | --- |
| 100-day average | +4.3% (error 2.6) | +3.5% (error 3.6) |
| 21 above 55 | +4.0% (2.6) | +5.1% (3.5) |
| 90-day change | +3.0% (2.6) | +3.1% (3.6) |
| MACD | +0.5% (2.6) | +0.9% (3.6) |
| 50-day break | +3.2% (2.6) | +3.1% (3.6) |
| Average of the five | +4.4% (2.6) | +3.6% (3.6) |

All point the right way, but none is convincing alone. MACD adds almost nothing.
