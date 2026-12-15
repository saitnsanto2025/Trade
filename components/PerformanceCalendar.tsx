"use client";

import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import { byDay, byMonth, dayKey, monthGrid, monthKey, summarize, tradeValues, type Sizing, type Unit } from "@/lib/calendar";
import { MARKET_LABEL, fmtNum } from "@/lib/format";
import type { TraderSettings } from "@/lib/sizing";
import { useNow } from "./TicketPanel";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function Arrow({ dir, onClick, label }: { dir: "prev" | "next"; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} aria-label={label} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-raised hover:text-text">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d={dir === "prev" ? "M9 2 4 7l5 5" : "m5 2 5 5-5 5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function PerformanceCalendar({ market, settings }: { market: string; settings: TraderSettings }) {
  const nowMs = useNow(60_000);
  const [view, setView] = useState<"month" | "year">("month");
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [unit, setUnit] = useState<Unit>("money");
  const [sizing, setSizing] = useState<Sizing>("fixed");

  const from = view === "month" ? new Date(year, month, 1).getTime() : new Date(year, 0, 1).getTime();
  const to = view === "month" ? new Date(year, month + 1, 1).getTime() : new Date(year + 1, 0, 1).getTime();
  const rows = useQuery(api.markets.calendar, { market, from, to });

  // Money is shown in one currency: KES when only NSE is selected, otherwise
  // USD (US stocks, Deriv, and crypto in USDT), leaving NSE out.
  const kes = market === "nse";
  const currency = kes ? "KES" : "USD";
  const capital = kes ? settings.capitalKes : settings.capitalUsd;

  const { cells, excluded } = useMemo(() => {
    const all = rows ?? [];
    const trades = unit === "money" && !kes ? all.filter((t) => t.market !== "nse") : all;
    const values = tradeValues(trades, unit, sizing, capital, settings.riskPct);
    return {
      cells: view === "month" ? byDay(trades, values) : byMonth(trades, values),
      excluded: all.length - trades.length,
    };
  }, [rows, unit, sizing, capital, settings.riskPct, view, kes]);

  const summary = summarize([...cells.values()]);
  const fmt = (v: number) =>
    unit === "r"
      ? `${v > 0 ? "+" : ""}${v.toFixed(2)}R`
      : `${v < 0 ? "−" : ""}${currency === "USD" ? "$" : "KES "}${Math.abs(v).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;
  const tone = (v: number) => (v > 0.0049 ? "bg-buy/80 text-white" : v < -0.0049 ? "bg-sell/80 text-white" : "bg-raised");
  const today = dayKey(nowMs);

  const step = (d: number) => {
    if (view === "year") return setYear(year + d);
    const m = month + d;
    setYear(year + Math.floor(m / 12));
    setMonth(((m % 12) + 12) % 12);
  };

  return (
    <section className="rounded-lg border border-line bg-panel" aria-label="Performance calendar">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">Performance calendar</h2>
          <p className="text-sm text-muted">
            Closed signals in {MARKET_LABEL[market].toLowerCase() === "all markets" ? "all markets" : MARKET_LABEL[market]}
            {unit === "money" && `, sized at ${fmtNum(settings.riskPct, 2)}% risk of ${currency} ${fmtNum(capital, 0)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="cal-unit">
            Show results as
          </label>
          <select
            id="cal-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
            className="rounded-md border border-line bg-raised px-2 py-1.5 text-sm outline-none focus:border-brass"
          >
            <option value="money">{kes ? "Shilling profit" : "Dollar profit"}</option>
            <option value="r">R multiple</option>
          </select>
          {unit === "money" && (
            <div role="radiogroup" aria-label="Position sizing" className="flex gap-3 text-sm">
              {(
                [
                  ["fixed", "Initial balance"],
                  ["compounding", "Running balance"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex cursor-pointer items-center gap-1.5">
                  <input type="radio" name="cal-sizing" checked={sizing === k} onChange={() => setSizing(k)} className="accent-[#c8a24a]" />
                  {label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-1">
          <Arrow dir="prev" onClick={() => step(-1)} label={view === "month" ? "Previous month" : "Previous year"} />
          <span className="expanded min-w-44 text-center text-xl font-semibold">
            {view === "month" ? `${MONTHS_LONG[month]} ${year}` : year}
          </span>
          <Arrow dir="next" onClick={() => step(1)} label={view === "month" ? "Next month" : "Next year"} />
        </div>
        <div role="radiogroup" aria-label="Calendar view" className="flex rounded-md border border-line bg-ink p-0.5">
          {(["month", "year"] as const).map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={`rounded px-4 py-1.5 text-sm font-semibold capitalize ${view === v ? "bg-raised text-text" : "text-muted hover:text-text"}`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className="num grid grid-cols-2 gap-x-6 gap-y-2 px-4 pb-3 text-sm sm:grid-cols-5">
        <div>
          <div className="text-xs text-muted">{view === "month" ? "Month" : "Year"} total</div>
          <div className={`text-lg font-semibold ${summary.total > 0 ? "text-buy" : summary.total < 0 ? "text-sell" : ""}`}>
            {summary.trades ? fmt(summary.total) : "—"}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">Trades</div>
          <div className="text-lg font-semibold">{summary.trades}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Win rate</div>
          <div className="text-lg font-semibold">{summary.winRate == null ? "—" : `${Math.round(summary.winRate * 100)}%`}</div>
        </div>
        <div>
          <div className="text-xs text-muted">{view === "month" ? "Green / red days" : "Green / red months"}</div>
          <div className="text-lg font-semibold">
            <span className="text-buy">{summary.green}</span> / <span className="text-sell">{summary.red}</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">Best / worst</div>
          <div className="text-lg font-semibold">
            {summary.best ? (
              <>
                <span className="text-buy">{fmt(summary.best.value)}</span>{" "}
                <span className="text-faint">/</span> <span className="text-sell">{fmt(summary.worst!.value)}</span>
              </>
            ) : (
              "—"
            )}
          </div>
        </div>
      </div>

      <div className="px-4 pb-4">
        {rows === undefined ? (
          <div className="h-80 animate-pulse rounded-md bg-raised" />
        ) : view === "month" ? (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[640px] table-fixed border-collapse">
              <thead>
                <tr>
                  {WEEKDAYS.map((d) => (
                    <th key={d} className="pb-2 text-center text-sm font-medium text-muted">
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthGrid(year, month).map((week, i) => (
                  <tr key={i}>
                    {week.map((d, j) => {
                      if (!d) return <td key={j} className="h-24 border border-line/60 bg-ink/40" />;
                      const key = dayKey(d.getTime());
                      const c = cells.get(key);
                      return (
                        <td
                          key={j}
                          className={`relative h-24 border border-line/60 p-2 align-top ${c ? tone(c.value) : "bg-ink"} ${
                            key === today ? "outline-2 -outline-offset-2 outline-brass" : ""
                          }`}
                        >
                          <div className={`text-right text-sm ${c ? "" : "text-faint"}`}>{d.getDate()}</div>
                          {c && (
                            <div className="mt-2 text-center">
                              <div className="num font-semibold">{fmt(c.value)}</div>
                              <div className="text-xs opacity-85">
                                {c.trades} trade{c.trades === 1 ? "" : "s"}
                              </div>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4 lg:grid-cols-6">
            {MONTHS.map((m, i) => {
              const key = monthKey(new Date(year, i, 1).getTime());
              const c = cells.get(key);
              return (
                <button
                  key={m}
                  onClick={() => {
                    setMonth(i);
                    setView("month");
                  }}
                  className={`h-24 p-3 text-left ${c ? tone(c.value) : "bg-ink hover:bg-raised"}`}
                >
                  <div className="text-sm font-semibold">{m}</div>
                  {c && (
                    <div className="mt-2">
                      <div className="num font-semibold">{fmt(c.value)}</div>
                      <div className="text-xs opacity-85">
                        {c.trades} trade{c.trades === 1 ? "" : "s"}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {rows && rows.length === 0 && (
          <p className="mt-3 text-sm text-muted">
            No signals closed with a result in this {view}. Days fill in as signals hit their stop or target.
          </p>
        )}
        {excluded > 0 && (
          <p className="mt-3 text-xs text-faint">
            {excluded} NSE trade{excluded === 1 ? " is" : "s are"} left out of the dollar view because they&apos;re in shillings.
            Pick NSE Kenya, or switch to R, to include them.
          </p>
        )}
      </div>
    </section>
  );
}
