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

Not run yet.
