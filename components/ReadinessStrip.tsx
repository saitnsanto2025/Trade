"use client";

import { useEffect, useRef } from "react";
import { fmtDate, fmtNum, relTime } from "@/lib/format";
import type { MarketRow } from "./types";

const STATUS = {
  pass: { text: "Validated, trade live", cls: "text-buy" },
  fail: { text: "Failed validation, do not trade", cls: "text-sell" },
  continue: { text: "Paper trading while it validates", cls: "text-brass" },
  not_started: { text: "Not reporting yet", cls: "text-faint" },
} as const;

function Bar({ percent, decision }: { percent: number; decision: keyof typeof STATUS }) {
  const color = decision === "pass" ? "bg-buy" : decision === "fail" ? "bg-sell" : "bg-brass";
  return (
    <div
      className="relative h-1.5 overflow-hidden rounded-full bg-line"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <div className={`absolute inset-y-0 left-0 rounded-full ${color}`} style={{ width: `${Math.max(1.5, percent)}%` }} />
    </div>
  );
}

export function ReadinessStrip({
  rows,
  market,
  onPick,
  detail = false,
}: {
  rows: MarketRow[] | null;
  market: string;
  onPick: (m: string) => void;
  /** Show the selected market's breakdown on phones too (always shown on desktop). */
  detail?: boolean;
}) {
  // On phones the cards scroll sideways: bring the chosen market into view.
  const strip = useRef<HTMLDivElement>(null);
  const ready = rows !== null;
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    strip.current?.scrollTo({ left: el ? el.offsetLeft - 16 : 0, behavior: "smooth" });
  }, [market, ready]);
  if (!rows) {
    return <section className="h-[112px] animate-pulse rounded-lg border border-line bg-panel lg:h-[132px]" aria-label="Loading validation progress" />;
  }
  const focus = market === "all" ? null : rows.find((r) => r.market === market) ?? null;

  return (
    <section aria-label="Validation progress by market" className="space-y-3">
      {/* Phones: one row that scrolls sideways. Wider: one grid, without an empty cell. */}
      <div ref={strip} className={`no-scrollbar relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto px-4 sm:mx-0 sm:grid sm:gap-px sm:overflow-hidden sm:rounded-lg sm:border sm:border-line sm:bg-line sm:px-0 ${rows.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-4"}`}>
        {rows.map((r) => {
          const rd = r.readiness;
          const st = STATUS[rd.decision];
          const active = market === r.market;
          return (
            <button
              key={r.market}
              onClick={() => onPick(active ? "all" : r.market)}
              aria-pressed={active}
              className={`group w-[72%] shrink-0 snap-start rounded-lg border bg-panel px-4 py-3 text-left transition-colors hover:bg-raised sm:w-auto sm:rounded-none sm:border-0 sm:py-4 ${
                active ? "border-brass bg-raised" : "border-line"
              }`}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className={`font-semibold ${active ? "text-brass" : ""}`}>{r.name}</span>
                <span className="num expanded text-2xl font-semibold">
                  {fmtNum(rd.percent, 0)}
                  <span className="text-sm text-muted">%</span>
                </span>
              </div>
              <div className={`mt-0.5 text-xs ${st.cls}`}>{st.text}</div>
              <div className="mt-3">
                <Bar percent={rd.percent} decision={rd.decision} />
              </div>
              <div className="num mt-2 flex justify-between gap-2 text-xs text-muted">
                <span>{rd.stage}</span>
                <span className="shrink-0">
                  {rd.decision === "pass"
                    ? "Passed"
                    : rd.etaDate
                      ? `Est. ${fmtDate(rd.etaDate)}`
                      : "No estimate yet"}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {focus && (
        <div className={`${detail ? "block" : "hidden lg:block"} rounded-lg border border-line bg-panel px-4 py-4 lg:px-5`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">
              {focus.name}
              <span className="ml-3 text-sm font-normal text-muted">{focus.venue}</span>
            </h2>
            <span className="text-xs text-faint">Updated {relTime(focus.readiness.updatedAt || null)}</span>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted">{focus.readiness.criteria}</p>
          {focus.readiness.tracks.length > 0 && (
            <ul className="mt-4 grid gap-x-8 gap-y-3 md:grid-cols-2">
              {focus.readiness.tracks.map((t) => {
                const pct = t.required > 0 ? Math.min(100, (t.current / t.required) * 100) : 0;
                return (
                  <li key={t.name}>
                    <div className="num flex justify-between gap-3 text-sm">
                      <span>{t.name}</span>
                      <span className="text-muted">
                        {fmtNum(t.current, 0)} of {fmtNum(t.required, 0)} {t.unit}
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <Bar percent={pct} decision={pct >= 100 ? "pass" : "continue"} />
                    </div>
                    {t.note && <div className="mt-1 text-xs text-faint">{t.note}</div>}
                  </li>
                );
              })}
            </ul>
          )}
          {focus.readiness.notes.length > 0 && (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-muted">
              {focus.readiness.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
