# Trade Desk

The web platform for both trading bots. One desk for these markets:

| Market | Source | Style |
| --- | --- | --- |
| Deriv (hidden) | `mt5` bot (Go), live 5-minute candles | Intraday scalps, up to 4 hours |
| US stocks | Prices from the `Data-collector` nightly job | DCA by market cycle, plus the model's 5-session swings |
| NSE Kenya | Prices from the nightly job, all listed companies | DCA by market cycle, plus the model's 60-session trades |
| Crypto | The platform itself, every hour | DCA by market cycle, BTC, ETH, SOL and AAVE only |

Deriv is hidden because its signals failed testing. They are still recorded. `lib/markets.ts` has the switch.

For every signal it shows the entry, stop loss, take profits, holding period and exit date, and the reasons behind it. No confidence number is shown: every model's number failed testing (`lib/scores.ts`). The position size is worked out from each trader's own capital and risk per trade. Buys are green and sells are red.

Each market also shows how far it is through validation, with an estimated date. Until a market passes, its signals are marked as paper trades.

Built with Next.js, Convex and Convex Auth. Charts use TradingView's open-source Lightweight Charts.

## Alerts and the installable app

- **Alerts**: every user chooses the markets they follow (any that isn't hidden) and which events matter to them: new signals, results, validation passed or failed. Open alert settings from the bell in the top bar. **Send a test** there sends a real notification to that device and says why if it fails. The app also repairs a device's registration each time it opens. Alerts appear in the bell's list and pop up while the desk is open.
- **Notifications on the device**: "Turn on notifications" in alert settings delivers the same alerts to the phone, tablet or computer, even when the app is closed. Tapping one opens that signal.
- **Install**: "Install app" in the top bar (Chrome, Edge, Android) installs Trade Desk with its own icon and window. On iPhone and iPad, use Safari → Share → **Add to Home Screen**. Apple only allows web notifications for apps opened from the Home Screen (iOS/iPadOS 16.4 or later).

## How data flows

```
mt5 bot ──────────┐  POST /ingest (Bearer INGEST_SECRET)
                  ├──────────────────────────────►  Convex  ◄──── Next.js app (signed-in, approved users)
Data-collector ───┘     signals, candles, outcomes, readiness
```

- **mt5**: `internal/platform` posts every new signal (at most one live signal per symbol). It also posts each closed 5-minute candle, follows each signal to its stop, target or 4-hour limit, and reports validation progress. Validation means 200 resolved signals that make money after costs, overall and in both halves.
- **DCA cycle** (`convex/cycle.ts`): runs here every hour, so crypto needs no bot. It fetches prices (Binance, or Coinbase) and on-chain data (Coin Metrics, or blockchain.com), and gives every stock on the desk (all NSE listings, 25 large US companies and SPY) a signal from the candles the nightly job sends. A stock with missing or old prices shows the reason instead of a signal. Rules and test results: [docs/DCA_BACKTEST.md](docs/DCA_BACKTEST.md). Which course lessons were built, and which failed testing: [docs/LESSONS.md](docs/LESSONS.md). To run it at once: Convex dashboard → Functions → `cycle:refreshCrypto` or `cycle:refreshStocks` → Run.
- **My plan** (`convex/plans.ts`): each person's weekly saving, cash and holdings, turned into this week's exact amount. It keeps records only and never places a trade. Every morning at 08:00 Nairobi time each person gets a short update on every market they follow (what changed, and how many to buy, sell or stay out of) and what is still to do in their plan. The tested plan still acts once a week, so each order is given once a week and repeated only until it is recorded.
- **Currency** (`convex/fx.ts`, super admin only): shillings to every currency and back. Rates come from [Frankfurter](https://frankfurter.dev) (central bank rates, no key), checked every 15 minutes, with [ExchangeRate-API](https://www.exchangerate-api.com) as the backup. The page updates itself when a new rate is stored.
- **Data health**: admins get an alert when a market's prices stop updating.
- **Data-collector**: `app/publish_to_platform.py` runs at the end of every nightly job. It sends the US and NSE trade plan (BUY / HOLD / EXIT / WAIT), daily candles, closed-trade results, and validation progress. Crypto from this job is ignored.

## Access

- `ephraimlichuma.w@gmail.com` becomes **super admin** when that address signs up. Sign up with it right after the first deploy. Convex Auth allows one account per email, so nobody else can take it afterwards.
- Everyone else who signs up waits for approval. Admins approve or remove people, or give an email access before that person signs up, from **People** in the top bar.
- Only the super admin can make or remove admins.

## Deploy (one time)

You need the deploy key for the `hushed-cheetah-898` Convex deployment. Get it from the Convex dashboard → project → Settings → **Deploy keys** → Generate production deploy key.

1. **Generate secrets** (on any computer with Node 20+):
   ```bash
   npm install
   node scripts/generate-secrets.mjs
   ```
2. **Convex dashboard → Settings → Environment Variables**, add:
   - `JWT_PRIVATE_KEY` and `JWKS`, from step 1
   - `INGEST_SECRET`, from step 1
   - `SITE_URL`, the site's URL once Vercel gives you one (e.g. `https://trade-desk.vercel.app`)
   - `SUPERADMIN_EMAIL`, optional; defaults to `ephraimlichuma.w@gmail.com`
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`, from step 1. These turn on phone and desktop notifications. Without them, alerts still show inside the app.
3. **Vercel**: import this repo. Under Environment Variables, add `CONVEX_DEPLOY_KEY` (the deploy key). `vercel.json` already sets the build command to `npx convex deploy --cmd 'npm run build'`. That pushes the backend and builds the site, and sets `NEXT_PUBLIC_CONVEX_URL` automatically.
4. **Delete the old data** left in the Convex project from the earlier Data-collector table (`stockPrices`): Convex dashboard → Functions → `maintenance:purgeLegacyData` → Run. It repeats until the table is empty and can't be undone. Then delete the empty table from the Data page.
5. **Sign up** on the site with the super admin email.
6. **Connect the bots** with the `INGEST_SECRET` value as `PLATFORM_INGEST_SECRET`:
   - mt5: environment variable `PLATFORM_INGEST_SECRET` (and `platform.enabled: true` in `config.yaml`, already on)
   - Data-collector: add `PLATFORM_INGEST_SECRET=...` to `stock-ai/.env.local` on the machine that runs the nightly jobs

   Both bots post to `https://hushed-cheetah-898.convex.site` by default. Set `PLATFORM_URL` to change it.

## Develop

```bash
npm install
npx convex dev      # needs a Convex login; regenerates convex/_generated
npm run dev
npm test            # backend, sizing and bot-payload contract tests (no network needed)
```

`tests/contract.test.ts` replays payloads captured from both bots' own test suites through the real `/ingest` endpoint. If a bot's payload format drifts, this test fails.

## Ingest API

`POST https://<deployment>.convex.site/ingest` with `Authorization: Bearer <INGEST_SECRET>`.

```jsonc
{ "kind": "signals", "source": "mt5" | "stock-ai", "items": [...], "snapshotMarkets": ["crypto"] }
{ "kind": "candles", "instrument": {"market","symbol","name","currency"}, "interval": "5m" | "1d", "candles": [{"t","o","h","l","c","v"}] }
{ "kind": "outcomes", "items": [{"externalId","status","outcomePrice","outcomeR","closedAt"}] }
{ "kind": "readiness", "items": [{"market","stage","percent","decision","etaDate","criteria","tracks","notes"}] }
```

Times are Unix seconds. Field-level validators are in `convex/ingest.ts`. 5-minute candles are rolled up into hourly and daily bars on arrival. 5-minute bars are kept for 45 days and hourly bars for two years.

## Money adviser (super admin only)

Settings on this platform's Convex deployment:

- `GROQ_API_KEY`: turns the chat on. The purchase check works without it. `ADVISER_MODEL` is optional.
- `FINANCE_SHARE_URL`: the company platform's Convex site address (`https://….convex.site`).
- `FINANCE_SHARE_SECRET`: a long random value, 32 characters or more, set to the same value on the company platform.

Tax rules, their sources and the date they were checked are in `lib/tax/kenya.ts`. Check them again after each Finance Act.

**Morning brief** (`convex/brief.ts`, `lib/brief.ts`): at 08:00 Nairobi time the super admin gets the day's finance news and two ideas. Stories come from public RSS feeds and always link to the source. The AI shortens them; a figure that isn't in the story is dropped. If the AI is unavailable, plain headlines are sent. It also explains two new money words a day, stored with the starting set in `lib/words.ts` under "Money words, explained". Every brief is kept, and past days are listed by date in the Money adviser.

## Automatic updates

Every open copy, in a browser or installed, checks `/version` each minute and reloads itself after a deployment. It waits while someone is using the app or has typed something, and returns to the same screen. See `lib/update.ts`.
