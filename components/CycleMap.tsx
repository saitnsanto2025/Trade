"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { PHASES } from "@/lib/cycle/assets";
import { LOOKBACK, STAGES, cameFrom, type Stage } from "@/lib/cycle/map";
import { MARKET_LABEL, fmtDate } from "@/lib/format";

export type MapData = NonNullable<FunctionReturnType<typeof api.cycle.map>>;
type Item = MapData[number];

const ticker = (x: Item) => (x.market === "crypto" ? x.symbol.replace("USDT", "") : x.symbol);
const INK = { buy: "var(--color-buy)", late: "var(--color-brass)", sell: "var(--color-sell)" };
const TEXT = { buy: "text-buy", late: "text-brass", sell: "text-sell" };

// Left to right along the curve: where each stage starts and ends. Equal ends make a single point.
const ARC: [number, number][] = [[0.04, 0.18], [0.215, 0.215], [0.245, 0.3], [0.32, 0.375], [0.395, 0.45], [0.475, 0.585], [0.64, 0.64], [0.675, 0.83]];
const wave = (u: number) => Math.cos(((u - 0.11) / 0.42) * Math.PI);

/** Names while they fit, otherwise how many. */
function here(items: Item[], room = 14) {
  const names = items.map(ticker).join("  ");
  return names.length <= room ? names : `${items.length} here`;
}

function Drawing({ at, phone, active, onPick }: { at: Item[][]; phone?: boolean; active: number | null; onPick: (i: number) => void }) {
  const W = phone ? 380 : 1000, H = phone ? 190 : 455, mid = phone ? 98 : 220, amp = phone ? 66 : 122;
  const x = (u: number) => u * W, y = (u: number) => mid + amp * wave(u);
  const path = (a: number, b: number) =>
    Array.from({ length: 41 }, (_, i) => a + ((b - a) * i) / 40).map((u, i) => `${i ? "L" : "M"}${x(u).toFixed(1)},${y(u).toFixed(1)}`).join("");
  const label = STAGES.flatMap((s, i) => (at[i].length ? [`${PHASES[s.phase].name}: ${at[i].length > 12 ? at[i].length : at[i].map(ticker).join(", ")}`] : [])).join(". ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={phone ? "w-full sm:hidden" : "hidden w-full sm:block"} role="img" aria-label={`Market cycle in eight stages. ${label}`}>
      <path d={path(0, 0.99)} stroke="var(--color-muted)" strokeWidth="2" fill="none" />
      {STAGES.map((s, i) => {
        const [a, b] = ARC[i], u = (a + b) / 2, px = x(u), py = y(u), on = at[i].length > 0, c = INK[s.tone], r = phone ? 11 : 13;
        // Where the words go on a wide screen: under the bottom, over the top, otherwise to the right of the curve.
        const low = i === 0, top = i === 5, cut = i === 6;
        const tx = low || top ? px : x(b) + (i === 7 ? -8 : cut ? 30 : 24), ty = low ? py + 42 : top ? py - 46 : i === 7 ? py - 6 : cut ? py - 8 : py;
        const anchor = low || top ? "middle" : "start";
        const chip = here(at[i]), cw = chip.length * 9.6 + 20;
        // Rising stages carry their coins on the left, outside the hill.
        const gx = low || top ? px - cw / 2 : cut ? tx + 168 : i === 7 ? tx : px - 28 - cw, gy = low || i === 7 ? ty + 28 : top ? ty - 46 : i === 1 ? py - 22 : py - 14;
        return (
          <g key={s.phase} onClick={() => onPick(i)} className="cursor-pointer">
            {b > a && <path d={path(a, b)} stroke={c} strokeWidth={phone ? 9 : 14} strokeOpacity={on ? 0.95 : 0.35} fill="none" />}
            <circle cx={px} cy={py} r={r} fill={on ? c : "var(--color-panel)"} stroke={active === i ? "var(--color-text)" : c} strokeWidth={on ? 3 : 2} />
            <text x={px} y={py + (phone ? 4.5 : 5)} textAnchor="middle" fontSize={phone ? 12.5 : 14} fontWeight="700" fill={on ? "var(--color-ink)" : "var(--color-text)"}>{i + 1}</text>
            {!phone && (
              <>
                <text x={tx} y={ty} textAnchor={anchor} fontSize="16" fontWeight="600" fill={c} opacity={on || active === i ? 1 : 0.8}>{PHASES[s.phase].name}</text>
                <text x={tx} y={ty + 18} textAnchor={anchor} fontSize="14" className={on || active === i ? "fill-text" : "fill-muted"}>{s.short}</text>
                {on && (
                  <g>
                    <rect x={gx} y={gy} width={cw} height="28" rx="6" fill="var(--color-raised)" stroke={c} strokeWidth="1.5" />
                    <text x={gx + cw / 2} y={gy + 19} textAnchor="middle" fontSize="15" fontWeight="700" className="fill-text">{chip}</text>
                  </g>
                )}
              </>
            )}
          </g>
        );
      })}
      <text x={W - 4} y={phone ? H - 4 : mid + amp + 44} textAnchor="end" fontSize={phone ? 12 : 14} className="fill-muted">Next cycle</text>
    </svg>
  );
}

const FIRST = 8;

function StageCard({ s, n, items, lookback, active, onPick, onOpen }: {
  s: Stage; n: number; items: Item[]; lookback: { days: number; text: string }; active: boolean; onPick: () => void; onOpen: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  const ph = PHASES[s.phase], open = active || items.length > 0;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <li className={`rounded-md border px-3 py-3 ${active ? "border-text" : items.length ? "border-line-strong bg-raised" : "border-line"}`}>
      <button onClick={onPick} aria-pressed={active} className="flex w-full items-start gap-2.5 text-left">
        <span className={`num grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${TEXT[s.tone]}`} style={{ borderColor: INK[s.tone] }}>{n}</span>
        <span className="min-w-0">
          <span className={`block font-semibold ${TEXT[s.tone]}`}>{ph.name}</span>
          <span className={`block text-sm ${open ? "hidden" : "sm:hidden"}`}>{s.short}</span>
        </span>
      </button>
      <div className={open ? "" : "hidden sm:block"}>
        <p className="mt-2 text-sm">{ph.plan}.</p>
        <p className="mt-1 text-xs text-muted">When: {s.when}.</p>
      </div>
      {items.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {shown.map((x) => {
            const from = cameFrom(x.moves, x.asOf, lookback.days, s.phase);
            return (
              <li key={x.key}>
                <button onClick={() => onOpen(x.key)} title={`${x.name}. Here since ${fmtDate(x.since)}. Open its chart`} className="min-h-9 rounded border border-line-strong bg-ink px-2 py-1 text-left text-sm font-semibold hover:border-brass">
                  {ticker(x)}
                  {from && <span className="block text-xs font-normal text-muted">was {STAGES.findIndex((z) => z.phase === from) + 1}, {PHASES[from].name}</span>}
                </button>
              </li>
            );
          })}
          {items.length > FIRST && (
            <li><button onClick={() => setAll(!all)} className="min-h-9 px-2 py-1 text-sm text-muted underline underline-offset-4 hover:text-text">{all ? "Show fewer" : `${items.length - FIRST} more`}</button></li>
          )}
        </ul>
      )}
    </li>
  );
}

export function CycleMapView({ data, market, timeframe, onOpen }: { data: MapData | null; market: string; timeframe: string; onOpen: (key: string) => void }) {
  const [active, setActive] = useState<number | null>(null);
  if (!data) return <section className="h-64 animate-pulse rounded-lg border border-line bg-panel" aria-label="Loading the cycle map" />;
  const at = STAGES.map((s) => data.filter((x) => x.phase === s.phase));
  const placed = at.reduce((a, x) => a + x.length, 0), none = data.length - placed;
  const lookback = LOOKBACK[timeframe] ?? LOOKBACK["1m"];
  const moved = at.flatMap((x, i) => x.filter((y) => cameFrom(y.moves, y.asOf, lookback.days, STAGES[i].phase))).length;
  const pick = (i: number) => setActive(active === i ? null : i);
  const what = market === "crypto" ? "coin" : market === "all" ? "coin and stock" : "stock";
  const date = Math.max(0, ...data.map((x) => x.asOf ?? 0));
  return (
    <section className="rounded-lg border border-line bg-panel" aria-label="Cycle map">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 className="font-semibold">Where each {what} is, and what to do</h2>
        {date > 0 && <span className="text-xs text-muted">{MARKET_LABEL[market]}, daily closes to {fmtDate(date)}</span>}
      </div>
      <div className="px-4 py-4">
        <div className="mx-auto max-w-5xl">
          <Drawing at={at} active={active} onPick={pick} />
          <Drawing at={at} active={active} onPick={pick} phone />
        </div>
        <p className="mt-3 text-sm">
          {placed === 0
            ? "No signal to place on the map yet."
            : moved
              ? <><b>{moved} of {placed}</b> moved to a different stage in the last {lookback.text}. Each shows where it was before.</>
              : <>Nothing changed stage in the last {lookback.text}.</>}
          {none > 0 && <span className="text-muted"> {none} {none === 1 ? "has" : "have"} no signal; the list below says why.</span>}
        </p>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {STAGES.map((s, i) => <StageCard key={s.phase} s={s} n={i + 1} items={at[i]} lookback={lookback} active={active === i} onPick={() => pick(i)} onOpen={onOpen} />)}
        </ol>
        <p className="mt-3 text-xs text-muted">
          The score runs from 0, cheapest in up to four years, to 100, most expensive. The drawing shows the order of a typical cycle, not a forecast: a {market === "crypto" ? "coin" : "stock"} can skip stages or go back. Sell stages apply only if you hold it.
        </p>
      </div>
    </section>
  );
}

export function CycleMap(p: { market: string; timeframe: string; onOpen: (key: string) => void }) {
  return <CycleMapView {...p} data={useQuery(api.cycle.map, { market: p.market }) ?? null} />;
}
