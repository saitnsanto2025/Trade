"use client";

import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, TIMEFRAMES, fmtPct, fmtPrice, relTime } from "@/lib/format";
import { aggregate, atrPct, rsi, trendLabel, volatilityPct, type Candle } from "@/lib/indicators";
import { STRATEGY } from "@/lib/cycle/signal";
import { PriceChart, type Level } from "./PriceChart";
import { PriceCredit } from "./PriceCredit";
import type { Instrument, Signal } from "./types";

const BARS_PER_YEAR: Record<string, number> = { "5m": 105_120, "1h": 8_760, "1d": 252 };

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

  const candles: Candle[] = useMemo(() => {
    const raw = data?.candles ?? [];
    // Keep roughly 100-300 bars on screen for readability.
    if (data?.interval === "5m" && timeframe === "1d") return aggregate(raw, 15 * 60_000);
    if (data?.interval === "1h" && timeframe === "1m") return aggregate(raw, 4 * 3_600_000);
    return raw;
  }, [data, timeframe]);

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
  const first = candles[0];
  const last = candles[candles.length - 1];
  const change = first && last ? ((last.c - first.o) / first.o) * 100 : null;
  const hi = candles.length ? Math.max(...candles.map((c) => c.h)) : null;
  const lo = candles.length ? Math.min(...candles.map((c) => c.l)) : null;
  const closes = candles.map((c) => c.c);
  const r = rsi(closes);
  const atr = atrPct(candles);
  const vol = data ? volatilityPct(data.candles, BARS_PER_YEAR[data.interval] ?? 252) : null;
  const trend = trendLabel(candles);
  const tfLabel = TIMEFRAMES.find((t) => t.key === timeframe)?.long ?? timeframe;
  // The change is measured over the bars on screen, which for daily-only
  // markets can be longer than the timeframe button suggests.
  const changeLabel = data?.fallback ? `the last ${candles.length} trading days` : tfLabel;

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
              {fmtPrice(inst.lastPrice)} <span className="text-sm font-normal text-muted">{inst.currency}</span>
            </div>
            <div className={`num text-sm ${change == null ? "text-muted" : change >= 0 ? "text-buy" : "text-sell"}`}>
              {fmtPct(change, 2, true)} over {changeLabel}
            </div>
            <div className="text-xs text-faint">Price updated {relTime(inst.lastTime)}</div>
          </div>
        )}
      </div>

      {data?.fallback && candles.length >= 2 && (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">
          This market publishes daily candles only, so {tfLabel} shows the last {candles.length} trading days.
        </p>
      )}
      <div className="relative h-[300px] shrink-0 px-1 pt-2 sm:h-[380px] lg:h-auto lg:min-h-[360px] lg:flex-1 lg:shrink">
        {data === undefined && instrumentKey ? (
          <div className="absolute inset-0 grid place-items-center text-muted">Loading prices…</div>
        ) : candles.length < 2 ? (
          <div className="absolute inset-0 grid place-items-center px-8 text-center text-muted">
            {instrumentKey
              ? "No price history for this instrument yet. It appears once its bot publishes candles."
              : "Prices appear here once a bot publishes its first candles."}
          </div>
        ) : (
          <PriceChart candles={candles} levels={levels} side={signal?.side ?? null} intraday={data?.interval !== "1d"} />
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
