"use client";

import { useAction, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, TIMEFRAMES, fmtPct, fmtPrice, relTime } from "@/lib/format";
import { aggregate, atrPct, rsi, trendLabel, volatilityPct, type Candle } from "@/lib/indicators";
import { STRATEGY } from "@/lib/cycle/signal";
import { PriceChart, type Level } from "./PriceChart";
import { PriceCredit } from "./PriceCredit";
import type { Instrument, Signal } from "./types";

const YEAR = 365 * 86_400_000;
const SHORT = ["4h", "1d", "1w", "1m"];
type Live = NonNullable<FunctionReturnType<typeof api.candles.live>> & { id: string };

/** Coins trade around the clock, so the shorter timeframes come straight from the exchange and keep updating. */
function useLive(key: string | null, timeframe: string) {
  const load = useAction(api.candles.live);
  const id = key?.startsWith("crypto:") && SHORT.includes(timeframe) ? `${key} ${timeframe}` : null;
  const [got, setGot] = useState<Live | { id: string; candles: null } | null>(null);
  useEffect(() => {
    if (!id || !key) return;
    let on = true;
    const run = () =>
      load({ instrumentKey: key, timeframe })
        .catch(() => null)
        // A failed update keeps the prices already on screen.
        .then((r) => on && setGot((old) => (r ? { ...r, id } : old?.id === id ? old : { id, candles: null })));
    void run();
    const timer = setInterval(() => document.visibilityState === "visible" && void run(), 60_000);
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [id, key, timeframe, load]);
  const mine = id && got?.id === id ? got : null;
  return { live: mine?.candles ? (mine as Live) : null, waiting: !!id && !mine };
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" | "flat" }) {
  const cls = tone === "up" ? "text-buy" : tone === "down" ? "text-sell" : "";
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className={`num mt-0.5 truncate font-semibold ${cls}`}>{value}</div>
    </div>
  );
}

export function ChartPanel({
  instrumentKey,
  instruments,
  onInstrument,
  timeframe,
  signal,
}: {
  instrumentKey: string | null;
  instruments: Instrument[];
  onInstrument: (key: string) => void;
  timeframe: string;
  signal: Signal | null;
}) {
  const data = useQuery(api.candles.range, instrumentKey ? { instrumentKey, timeframe } : "skip");

  const { live, waiting } = useLive(instrumentKey, timeframe);

  // `all` includes earlier bars that only feed the averages; `candles` is what's on screen.
  const all: Candle[] = useMemo(() => {
    if (live) return live.candles;
    const raw = data?.candles ?? [];
    // Keep roughly 100-300 bars on screen for readability.
    if (data?.interval === "5m" && timeframe === "1d") return aggregate(raw, 15 * 60_000);
    if (data?.interval === "1h" && timeframe === "1m") return aggregate(raw, 4 * 3_600_000);
    return raw;
  }, [data, live, timeframe]);
  const lead = live ? live.lead : data?.interval === "1d" ? data.lead : 0;
  const candles = useMemo(() => all.slice(lead), [all, lead]);
  const daily = !live && data?.interval === "1d";

  const levels: Level[] = useMemo(() => {
    if (!signal) return [];
    // A DCA plan has no entry price: it only carries the last close, already on the chart.
    const out: Level[] = signal.strategy === STRATEGY ? [] : [{ price: signal.entry, label: "Entry", kind: "entry" }];
    if (signal.stop != null) out.push({ price: signal.stop, label: "Stop", kind: "stop" });
    if (signal.target1 != null) out.push({ price: signal.target1, label: "TP1", kind: "target" });
    if (signal.target2 != null) out.push({ price: signal.target2, label: "TP2", kind: "target" });
    return out;
  }, [signal]);

  const inst = data?.instrument ?? null;
  const first = lead > 0 ? all[lead - 1].c : candles[0]?.o;
  const last = candles[candles.length - 1];
  const change = first && last ? ((last.c - first) / first) * 100 : null;
  const hi = candles.length ? Math.max(...candles.map((c) => c.h)) : null;
  const lo = candles.length ? Math.min(...candles.map((c) => c.l)) : null;
  const closes = all.map((c) => c.c);
  const r = rsi(closes);
  const atr = atrPct(all);
  // Stocks don't trade every day, so count the bars there really are in a year.
  const perYear = all.length > 1 ? ((all.length - 1) * YEAR) / (all[all.length - 1].t - all[0].t) : 252;
  const vol = volatilityPct(all, perYear);
  const trend = trendLabel(all);
  const tfLabel = TIMEFRAMES.find((t) => t.key === timeframe)?.long ?? timeframe;
  const tooShort = daily && data.fallback;
  const changeLabel = tooShort ? "1 week" : tfLabel;
  const price = live && last ? { now: last.c, at: null } : { now: inst?.lastPrice, at: inst?.lastTime };

  return (
    <section className="flex flex-col rounded-lg border border-line bg-panel lg:min-h-[520px]" aria-label="Price chart">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <label className="sr-only" htmlFor="instrument">
            Instrument
          </label>
          <select
            id="instrument"
            value={instrumentKey ?? ""}
            onChange={(e) => onInstrument(e.target.value)}
            className="max-w-full truncate rounded-md border border-line bg-raised px-2 py-1.5 text-lg font-semibold outline-none focus:border-brass sm:max-w-full"
          >
            {!instrumentKey && <option value="">No instruments yet</option>}
            {["deriv", "us", "nse", "crypto"].map((m) => {
              const list = instruments.filter((i) => i.market === m);
              if (!list.length) return null;
              return (
                <optgroup key={m} label={MARKET_LABEL[m]}>
                  {list.map((i) => (
                    <option key={i.key} value={i.key}>
                      {i.name && i.name !== i.symbol ? `${i.symbol}, ${i.name}` : i.symbol}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>
        {inst && (
          <div className="w-full sm:ml-auto sm:w-auto sm:text-right">
            <div className="num expanded text-2xl font-semibold">
              {fmtPrice(price.now)} <span className="text-sm font-normal text-muted">{inst.currency}</span>
            </div>
            <div className={`num text-sm ${change == null ? "text-muted" : change >= 0 ? "text-buy" : "text-sell"}`}>
              {fmtPct(change, 2, true)} over {changeLabel}
            </div>
            <div className="text-xs text-faint">{live ? `Live from ${live.source}` : `Price updated ${relTime(price.at)}`}</div>
          </div>
        )}
      </div>

      {tooShort && !waiting && candles.length >= 2 && (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">
          {inst?.market === "crypto" ? "Live prices can't be reached right now" : "This market has one price a day"}, so {tfLabel} shows the last week, the shortest view there is.
        </p>
      )}
      <div className="relative h-[300px] shrink-0 px-1 pt-2 sm:h-[380px] lg:h-auto lg:min-h-[360px] lg:flex-1 lg:shrink">
        {(data === undefined || waiting) && instrumentKey ? (
          <div className="absolute inset-0 grid place-items-center text-muted">Loading prices…</div>
        ) : candles.length < 2 ? (
          <div className="absolute inset-0 grid place-items-center px-8 text-center text-muted">
            {instrumentKey
              ? "No price history for this instrument yet. It appears once its bot publishes candles."
              : "Prices appear here once a bot publishes its first candles."}
          </div>
        ) : (
          <PriceChart view={`${instrumentKey} ${timeframe}`} candles={all} lead={lead} levels={levels} side={signal?.side ?? null} intraday={!daily} />
        )}
      </div>

      <div className="grid grid-cols-3 gap-x-4 gap-y-3 border-t border-line px-4 py-3 sm:grid-cols-6">
        <Stat label="Trend (20/50 avg)" value={trend?.label ?? "—"} tone={trend?.tone} />
        <Stat
          label="RSI 14"
          value={r == null ? "—" : `${r.toFixed(0)}${r >= 70 ? " overbought" : r <= 30 ? " oversold" : ""}`}
          tone={r == null ? undefined : r >= 70 ? "down" : r <= 30 ? "up" : undefined}
        />
        <Stat label="Avg true range" value={fmtPct(atr, 2)} />
        <Stat label="Volatility, annual" value={fmtPct(vol, 0)} />
        <Stat label="Range high" value={fmtPrice(hi)} />
        <Stat label="Range low" value={fmtPrice(lo)} />
      </div>
      {inst?.market === "nse" && <PriceCredit className="border-t border-line px-4 py-2" />}
    </section>
  );
}
