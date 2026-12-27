"use client";

import { useEffect, useRef, useState } from "react";
import { MARKET_LABEL, TIMEFRAMES, fmtDate, fmtMoney, fmtNum, fmtPrice, relTime } from "@/lib/format";
import { sizePosition, type TraderSettings } from "@/lib/sizing";
import { PriceCredit } from "./PriceCredit";
import { actionLabel, sideStyle } from "./TicketPanel";
import { STRATEGY } from "@/lib/cycle/signal";
import type { Signal } from "./types";

type Kind = "all" | "buy" | "sell" | "wait";
const kindOf = (s: Signal): Kind => (s.action === "BUY" ? "buy" : s.side === "sell" ? "sell" : "wait");
/** The bar only means something for a model's confidence, or a phase with a price level. */
const hasScore = (s: Signal) => !s.scoreFailed && (s.strategy !== STRATEGY || (s.confidence > 0 && s.confidence !== 50));
const HORIZON_LABEL: Record<string, string> = Object.fromEntries(TIMEFRAMES.map((t) => [t.key, t.label]));

export function SignalBoard({
  signals,
  selectedId,
  onSelect,
  settings,
  timeframe,
  allHorizons,
  onToggleHorizons,
  marketLabel,
}: {
  signals: Signal[] | null;
  selectedId: string | null;
  onSelect: (s: Signal) => void;
  settings: TraderSettings;
  timeframe: string;
  allHorizons: boolean;
  onToggleHorizons: () => void;
  marketLabel: string;
}) {
  const tf = TIMEFRAMES.find((t) => t.key === timeframe);
  const [kind, setKind] = useState<Kind>("all");
  const [find, setFind] = useState("");
  // On phones, keep the box at the top while typing so matches show above the keyboard.
  const box = useRef<HTMLInputElement>(null);
  const lift = () => {
    if (window.innerWidth < 1024 && document.activeElement === box.current) box.current?.scrollIntoView({ block: "start" });
  };
  useEffect(() => {
    if (find) lift();
  }, [find]);
  const count = (k: Kind) => signals?.filter((s) => kindOf(s) === k).length ?? 0;
  const q = find.trim().toLowerCase();
  const list = (signals ?? []).filter(
    (s) => (kind === "all" || kindOf(s) === kind) && (!q || s.symbol.toLowerCase().includes(q) || (s.name ?? "").toLowerCase().includes(q)),
  );

  return (
    <section className={`rounded-lg border border-line bg-panel ${q ? "max-lg:min-h-dvh" : ""}`} aria-label="Signals">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">Signals in {marketLabel.toLowerCase() === "all markets" ? "all markets" : marketLabel}</h2>
          {!signals && <p className="text-sm text-muted">Loading…</p>}
          {signals?.some((s) => s.market === "nse") && <PriceCredit />}
        </div>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={!allHorizons} onChange={onToggleHorizons} className="h-5 w-5 accent-[#c8a24a]" />
          Only trades held about {tf?.long ?? timeframe}
        </label>
      </div>

      {signals && signals.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div role="radiogroup" aria-label="Show" className="num grid w-full grid-cols-4 gap-1 rounded-md border border-line bg-ink p-0.5 text-sm sm:w-auto">
            {([["all", "All", signals.length], ["buy", "Buy", count("buy")], ["sell", "Sell", count("sell")], ["wait", "Wait", count("wait")]] as const).map(([k, label, n]) => (
              <button
                key={k}
                role="radio"
                aria-checked={kind === k}
                title={k === "sell" ? "Sell or avoid" : k === "wait" ? "Hold or wait" : undefined}
                onClick={() => setKind(k)}
                className={`h-9 rounded px-2 font-semibold sm:px-4 ${kind === k ? "bg-raised text-text" : "text-muted"}`}
              >
                {label} <span className={k === "buy" ? "text-buy" : k === "sell" ? "text-sell" : "text-muted"}>{n}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            ref={box}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onFocus={() => setTimeout(lift, 300)}
            placeholder="Find a stock or coin"
            aria-label="Find a stock or coin"
            className="h-10 w-full scroll-mt-3 rounded-md border border-line bg-ink px-3 outline-none focus:border-brass sm:w-56"
          />
        </div>
      )}

      {signals && signals.length > 0 && !list.length ? (
        <p className="px-6 py-10 text-center text-sm text-muted">
          Nothing matches.{" "}
          <button className="py-1 underline underline-offset-4 hover:text-text" onClick={() => { setKind("all"); setFind(""); }}>Show everything</button>
        </p>
      ) : signals && signals.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="font-semibold">No live signals here right now</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            {allHorizons
              ? "The bots publish new signals as markets move. Check the other markets, or come back after the next run."
              : `Nothing is set up to be held for about ${tf?.long}. Untick the filter to see every horizon.`}
          </p>
        </div>
      ) : (
        <>
        <ul className="divide-y divide-line/60 md:hidden">
          {list.map((s) => {
            const st = sideStyle(s.side);
            const size = sizePosition(s, settings);
            const selected = s.id === selectedId;
            return (
              <li key={s.id}>
                <button
                  onClick={() => onSelect(s)}
                  aria-pressed={selected}
                  className={`w-full px-4 py-3 text-left ${selected ? "bg-raised" : ""}`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-bold ${st.solid}`}>{actionLabel(s)}</span>
                    <span className="font-semibold">{s.symbol}</span>
                    <span className="min-w-0 truncate text-xs text-muted">{s.name && s.name !== s.symbol ? s.name : MARKET_LABEL[s.market]}</span>
                    <span className={`ml-auto shrink-0 text-xs font-semibold ${s.validated ? "text-buy" : "text-brass"}`}>
                      {s.validated ? "Validated" : "Paper"}
                    </span>
                  </div>
                  {s.strategy === STRATEGY ? (
                    <p className="mt-2 text-sm">
                      <span className={`font-semibold ${st.text}`}>{s.analytics.phase ?? "No signal"}.</span> {s.analytics.plan ?? s.analytics.reasons?.[0]}
                    </p>
                  ) : (
                  <div className="num mt-2 grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-muted">Entry</div>
                      {fmtPrice(s.entry)}
                    </div>
                    <div>
                      <div className="text-xs text-muted">Stop</div>
                      {fmtPrice(s.stop)}
                    </div>
                    <div>
                      <div className="text-xs text-muted">Target</div>
                      <span className={st.text}>{fmtPrice(s.target1)}</span>
                    </div>
                  </div>
                  )}
                  <div className="num mt-2 flex justify-between gap-3 text-xs text-muted">
                    <span>
                      {s.strategy === STRATEGY
                        ? `Weekly DCA plan, last close ${fmtPrice(s.entry)}`
                        : `${s.strategy}, hold ${s.holdLabel}${hasScore(s) ? `, confidence ${fmtNum(s.confidence, 0)}` : ""}`}
                    </span>
                    <span className="shrink-0 text-text">{size.ok ? fmtMoney(size.stake ?? size.notional, size.currency) : ""}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="scrollbar-thin hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1080px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-2 pl-4 font-medium">Signal</th>
                <th className="px-2 py-2 font-medium">Instrument</th>
                <th className="px-2 py-2 font-medium">Horizon</th>
                <th className="px-2 py-2 text-right font-medium">Entry</th>
                <th className="px-2 py-2 text-right font-medium">Stop</th>
                <th className="px-2 py-2 text-right font-medium">Target</th>
                <th className="px-2 py-2 text-right font-medium">Reward : risk</th>
                <th className="px-2 py-2 font-medium">Score</th>
                <th className="px-2 py-2 text-right font-medium">Amount to enter</th>
                <th className="px-2 py-2 font-medium">Exit by</th>
                <th className="py-2 pr-4 pl-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const st = sideStyle(s.side);
                const size = sizePosition(s, settings);
                const selected = s.id === selectedId;
                return (
                  <tr
                    key={s.id}
                    onClick={() => onSelect(s)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(s);
                      }
                    }}
                    tabIndex={0}
                    aria-selected={selected}
                    className={`cursor-pointer border-b border-line/60 transition-colors hover:bg-raised ${selected ? "bg-raised" : ""}`}
                  >
                    <td className="py-2.5 pr-2 pl-4">
                      <div className="flex items-center gap-2">
                        <span className={`h-6 w-1 rounded-full ${selected ? "bg-brass" : s.side === "buy" ? "bg-buy" : s.side === "sell" ? "bg-sell" : "bg-line-strong"}`} />
                        <span className={`rounded px-2 py-0.5 text-xs font-bold ${st.solid}`}>{actionLabel(s)}</span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="font-semibold">{s.symbol}</div>
                      <div className="text-xs text-muted">{s.name && s.name !== s.symbol ? s.name : MARKET_LABEL[s.market]}</div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div>{s.holdLabel}</div>
                      <div className="text-xs text-muted">{s.strategy === STRATEGY ? "DCA cycle" : `${HORIZON_LABEL[s.horizon]} horizon`}</div>
                    </td>
                    <td className="num px-2 py-2.5 text-right">{fmtPrice(s.entry)}</td>
                    {s.strategy === STRATEGY ? (
                      <td colSpan={3} className="max-w-[340px] px-2 py-2.5">
                        <div className={`font-semibold ${st.text}`}>{s.analytics.phase ?? "No signal"}</div>
                        <div className="text-xs text-muted">{s.analytics.plan ?? s.analytics.reasons?.[0]}</div>
                      </td>
                    ) : (
                      <>
                        <td className="num px-2 py-2.5 text-right text-muted">{fmtPrice(s.stop)}</td>
                        <td className={`num px-2 py-2.5 text-right ${st.text}`}>{fmtPrice(s.target1)}</td>
                        <td className="num px-2 py-2.5 text-right">{size.ok && size.rr1 != null ? `${size.rr1.toFixed(2)} : 1` : "—"}</td>
                      </>
                    )}
                    <td className="px-2 py-2.5">
                      <div className={hasScore(s) ? "flex items-center gap-2" : "hidden"}>
                        <div className="h-1.5 w-16 rounded-full bg-line">
                          <div className={`h-full rounded-full ${s.side === "sell" ? "bg-sell" : "bg-buy"}`} style={{ width: `${s.confidence}%` }} />
                        </div>
                        <span className="num">{fmtNum(s.confidence, 0)}</span>
                      </div>
                    </td>
                    <td className="num px-2 py-2.5 text-right">
                      {s.strategy === STRATEGY ? <span className="text-muted">Weekly</span> : size.ok ? fmtMoney(size.stake ?? size.notional, size.currency) : <span className="text-faint">—</span>}
                    </td>
                    <td className="px-2 py-2.5">
                      {s.strategy === STRATEGY ? (
                        <div className="text-muted">Phase change</div>
                      ) : (
                        <>
                          <div className="num">{fmtDate(s.validUntil, s.market === "deriv")}</div>
                          <div className="text-xs text-muted">{relTime(s.validUntil)}</div>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 pl-2">
                      <span className={`text-xs font-semibold ${s.validated ? "text-buy" : "text-brass"}`}>
                        {s.validated ? "Validated" : "Paper"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}
