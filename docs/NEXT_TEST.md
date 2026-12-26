# Next test: market mood and US money supply in the crypto score

**Written on 26 December 2026, before any of this data was seen.** The rules below and `scripts/ideas.mjs` must not change once results are known. A change after that is a new idea and needs a new test.

## The three ideas

Each one is added alone to the version 3 score, counting once, and ranked from 0 to 100 against its own last four years like every other indicator.

| Idea | Data | What it means |
| --- | --- | --- |
| Market mood | Fear & Greed Index, 30-day average | Greed counts as expensive, fear as cheap |
| Fed balance sheet | FRED `WALCL`, growth over a year | Fast growth counts as a reason to buy |
| US money supply | FRED `M2SL`, growth over a year | Fast growth counts as a reason to buy |

Values are used only once they would have been published: a week after the date for `WALCL`, 60 days for `M2SL`.

## Pass mark

An idea must do **all** of this in **both** periods, March 2019 to 2021 and 2022 onwards:

1. End with more than version 3, on average over all coins.
2. Do better than version 3 on more than half the coins.
3. Not deepen the average worst fall by more than 2 points.
4. Beat luck: sliding the indicator to random dates does at least as well in no more than 1.7% of 1,000 runs (5%, divided by three ideas).

If more than one passes, only the one with the lowest luck figure in the later period is adopted. A combination would need its own test.

Anything that fails is recorded here and in LESSONS.md as rejected, and changes nothing.

## Checking the test itself

`--check` runs it on made-up data. An indicator that knows the next 60 days passed. Of 20 meaningless ones, none did. The bar is high, so a small real effect could still be missed.

## Limits

- Fear & Greed starts in February 2018, so it has under three years in the first period.
- `M2SL` and `WALCL` are today's figures. Money supply is revised after it is first published, which slightly flatters it.
- The years from 2022 have been used in earlier tests, so they are not fresh.

## Results

Run once on 26 December 2026, with the rules and script above unchanged. Fear & Greed ran from 1 February 2018 to 26 December 2026, `WALCL` to 16 December 2026 and `M2SL` to November 2026.

| Idea | Period | Coins | Change against version 3 | Better / worse | Average worst fall | Luck | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Market mood | March 2019 to 2021 | 18 | -8.2% | 2 / 16 | 1.0 points shallower | 81.4% | Fail |
| | 2022 on | 31 | -1.5% | 10 / 21 | 0.9 points deeper | 55.4% | Fail |
| Fed balance sheet | March 2019 to 2021 | 18 | +19.9% | 16 / 2 | 3.2 points deeper | 3.3% | Fail |
| | 2022 on | 31 | -5.3% | 7 / 24 | 0.7 points shallower | 84.9% | Fail |
| US money supply | March 2019 to 2021 | 18 | +20.2% | 14 / 4 | 4.3 points deeper | 6.3% | Fail |
| | 2022 on | 31 | -4.5% | 6 / 25 | 0.1 points shallower | 74.4% | Fail |

**All three are rejected. The score stays at version 3.**

The two money measures looked strong up to 2021, when a single burst of money creation came with a crypto boom, then made results worse. One event is not a pattern. Market mood hurt in both periods.
