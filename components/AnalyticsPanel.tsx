"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, fmtNum, fmtPct, relTime } from "@/lib/format";
import type { MarketRow, Performance } from "./types";

function Curve({ points }: { points: Performance["curve"] }) {
  if (points.length < 2) return <div className="grid h-24 place-items-center text-sm text-faint">Not enough closed trades for a curve yet.</div>;
  const w = 600;
  const h = 96;
  const xs = points.map((p) => p.t);
  const ys = points.map((p) => p.cumR);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(0, ...ys);
  const y1 = Math.max(0, ...ys);
  const X = (t: number) => ((t - x0) / (x1 - x0 || 1)) * w;
  const Y = (v: number) => h - ((v - y0) / (y1 - y0 || 1)) * h;
  const d = points.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.cumR).toFixed(1)}`).join("");
  const up = ys[ys.length - 1] >= 0;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-24 w-full" preserveAspectRatio="none" role="img" aria-label="Cumulative result in R over time">
      <line x1="0" x2={w} y1={Y(0)} y2={Y(0)} stroke="#34486d" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={up ? "#22b573" : "#e5484d"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function AnalyticsPanel({ rows, market }: { rows: MarketRow[] | null; market: string }) {
  const perf = useQuery(api.markets.performance, { market, days: 90 });
  const shown = rows ? (market === "all" ? rows : rows.filter((r) => r.market === market)) : [];

  return (
    <section className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="rounded-lg border border-line bg-panel">
        <h2 className="border-b border-line px-4 py-3 font-semibold">Market breadth</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="px-4 py-2 font-medium">Market</th>
              <th className="px-2 py-2 font-medium">Buy vs sell</th>
              <th className="py-2 pr-4 pl-2 text-right font-medium sm:px-2">Live</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Avg score</th>
              <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Last update</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const total = r.buys + r.sells;
              const buyPct = total ? (r.buys / total) * 100 : 0;
              return (
                <tr key={r.market} className="border-t border-line/60">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold">{r.name}</div>
                    <div className="hidden text-xs text-muted sm:block">{r.style}</div>
                  </td>
                  <td className="px-2 py-2.5">
                    {total ? (
                      <div>
                        <div className="flex h-2 w-24 overflow-hidden sm:w-36 rounded-full bg-line">
                          <div className="bg-buy" style={{ width: `${buyPct}%` }} />
                          <div className="bg-sell" style={{ width: `${100 - buyPct}%` }} />
                        </div>
                        <div className="num mt-1 text-xs text-muted">
                          <span className="text-buy">{r.buys}</span> / <span className="text-sell">{r.sells}</span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-faint">No open calls</span>
                    )}
                  </td>
                  <td className="num py-2.5 pr-4 pl-2 text-right sm:px-2">{r.liveSignals}</td>
                  <td className="num hidden px-2 py-2.5 text-right sm:table-cell">{r.avgConfidence == null ? "—" : fmtNum(r.avgConfidence, 0)}</td>
                  <td className="hidden px-4 py-2.5 text-right text-xs text-muted sm:table-cell">{relTime(r.lastUpdate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-line bg-panel">
        <h2 className="border-b border-line px-4 py-3 font-semibold">
          Track record, last 90 days{market !== "all" ? `, ${MARKET_LABEL[market]}` : ""}
        </h2>
        <div className="px-4 py-3">
          {perf === undefined || perf === null ? (
            <div className="h-36 animate-pulse rounded bg-raised" />
          ) : perf.trades === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              No signals have closed with a result yet. Wins and losses appear here as trades hit their stop or target.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted">Closed trades</div>
                  <div className="num text-lg font-semibold">{perf.trades}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Win rate</div>
                  <div className="num text-lg font-semibold">{fmtPct((perf.winRate ?? 0) * 100, 0)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Avg per trade</div>
                  <div className={`num text-lg font-semibold ${(perf.avgR ?? 0) >= 0 ? "text-buy" : "text-sell"}`}>
                    {(perf.avgR ?? 0) >= 0 ? "+" : ""}
                    {fmtNum(perf.avgR, 2)}R
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Total</div>
                  <div className={`num text-lg font-semibold ${perf.totalR >= 0 ? "text-buy" : "text-sell"}`}>
                    {perf.totalR >= 0 ? "+" : ""}
                    {fmtNum(perf.totalR, 1)}R
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <Curve points={perf.curve} />
              </div>
              <p className="text-xs text-faint">R is the amount risked on a trade: +2R means the trade made twice what it risked.</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
