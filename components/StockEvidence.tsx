"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { STOCK_COST } from "@/lib/cycle/signal";
import { MARKET_LABEL, fmtDate } from "@/lib/format";

export type Evidence = NonNullable<FunctionReturnType<typeof api.cycle.evidence>>;
const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };

export function StockEvidenceView({ market, data }: { market: "us" | "nse"; data: Evidence | null }) {
  const [all, setAll] = useState(false);
  if (!data) return <section className="h-40 animate-pulse rounded-lg border border-line bg-panel" aria-label="Loading backtest" />;
  const t = data.tested;
  const beatWeekly = t.filter((x) => x.plan > x.weekly).length;
  const beatMix = t.filter((x) => x.plan > x.mix).length;
  // Best and worst together, so the list never flatters the plan.
  const rows = all || t.length <= 6 ? t : [...t.slice(0, 3), ...t.slice(-3)];
  return (
    <section className="rounded-lg border border-line bg-panel" aria-label={`DCA backtest on ${MARKET_LABEL[market]}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="font-semibold">DCA rules on {MARKET_LABEL[market]}, past prices</h2>
        <span className="text-xs text-muted">{data.withSignal} of {data.total} have a signal{data.lastPrice ? `, prices to ${fmtDate(data.lastPrice)}` : ""}</span>
      </div>
      {market === "us" && <p className="px-4 pt-3 text-sm text-muted">This desk follows 25 large US companies and the S&amp;P 500 fund (SPY), not every US stock. A company that isn&apos;t listed here isn&apos;t being watched.</p>}
      {!t.length ? (
        <p className="px-4 py-6 text-sm text-muted">No stock has enough stored prices to test yet. About two years of daily prices are needed; the nightly job sends them.</p>
      ) : (
        <div className="px-4 py-4">
          <p className="text-base">
            The plan beat buying every week on <b>{beatWeekly} of {t.length}</b> stocks, and beat simply holding the same share of cash on <b>{beatMix}</b>. Even random signals can win on
            most stocks when they all move together, so this can warn you off but can&apos;t prove the plan works.
          </p>
          <p className="mt-1 text-sm text-muted">
            What each 1.00 saved weekly became, with {(STOCK_COST[market] * 100).toFixed(1)}% assumed cost per trade. Dividends are left out, which favours the plan because it holds more cash.
          </p>
          <div className="scrollbar-thin mt-3 overflow-x-auto">
            <table className="num w-full text-xs sm:text-sm">
              <thead>
                <tr className="text-right text-xs text-muted">
                  <th className="py-2 pr-2 text-left font-medium">Stock</th>
                  <th className="px-2 py-2 font-medium">This plan</th>
                  <th className="px-2 py-2 font-medium">Buy every week</th>
                  <th className="px-2 py-2 font-medium">Same cash share, no timing</th>
                  <th className="py-2 pl-2 font-medium">Worst fall, plan vs weekly</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-line text-right font-semibold">
                  <td className="py-2 pr-2 text-left">Middle stock</td>
                  <td className="px-2 py-2">{median(t.map((x) => x.plan)).toFixed(2)}</td>
                  <td className="px-2 py-2">{median(t.map((x) => x.weekly)).toFixed(2)}</td>
                  <td className="px-2 py-2">{median(t.map((x) => x.mix)).toFixed(2)}</td>
                  <td className="py-2 pl-2">{Math.round(median(t.map((x) => x.planDrop)) * 100)}% vs {Math.round(median(t.map((x) => x.weeklyDrop)) * 100)}%</td>
                </tr>
                {rows.map((x) => (
                  <tr key={x.symbol} className="border-t border-line/60 text-right">
                    <td className="py-2 pr-2 text-left" title={x.name}>{x.symbol}</td>
                    <td className={`px-2 py-2 font-semibold ${x.plan > x.weekly ? "text-buy" : ""}`}>{x.plan.toFixed(2)}</td>
                    <td className="px-2 py-2">{x.weekly.toFixed(2)}</td>
                    <td className="px-2 py-2">{x.mix.toFixed(2)}</td>
                    <td className="py-2 pl-2">{Math.round(x.planDrop * 100)}% vs {Math.round(x.weeklyDrop * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {t.length > 6 && (
            <button onClick={() => setAll(!all)} className="mt-2 py-2 text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-text">
              {all ? "Show the best and worst three" : `Show all ${t.length}, best to worst`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function StockEvidence({ market }: { market: "us" | "nse" }) {
  return <StockEvidenceView market={market} data={useQuery(api.cycle.evidence, { market }) ?? null} />;
}
