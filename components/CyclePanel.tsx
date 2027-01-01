"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { COINS, INDICATORS, MANUAL, PHASES, SCALE, scaleLabel, scaleScore } from "@/lib/cycle/assets";
import backtest from "@/lib/cycle/backtest.json";
import luck from "@/lib/cycle/luck.json";
import { VOTES } from "@/lib/cycle/trend";
import type { IndicatorKey, Phase } from "@/lib/cycle/engine";
import { fmtDate, fmtNum, fmtPrice, relTime } from "@/lib/format";
import { useNow } from "./TicketPanel";

export type CycleData = NonNullable<FunctionReturnType<typeof api.cycle.crypto>>;
type Coin = CycleData["coins"][number];

const READING_DAYS = 14;
const short = (symbol: string) => symbol.replace("USDT", "");
const tone = (p?: string) => {
  const side = p ? PHASES[p as Phase].side : "neutral";
  return side === "buy" ? "text-buy" : side === "sell" ? "text-sell" : "text-brass";
};

// Where each phase sits on the cycle, left (bottom) to right (after the top).
const SPOT: Record<Phase, number> = {
  SDCA_BUY: 0.13, LUMP_SUM: 0.22, DCA: 0.29, DCA_MANAGE: 0.36, DCA_SMALLCAPS: 0.43, SDCA_SELL: 0.54, CUT: 0.65, AVOID: 0.77,
};
const W = 900;
const H = 230;
const cx = (u: number) => u * W;
const cy = (u: number) => 118 + 72 * Math.cos(((u - 0.13) / 0.41) * Math.PI);

function Curve({ coins, phone = false }: { coins: Coin[]; phone?: boolean }) {
  const fs = phone ? 30 : 16;
  const line = Array.from({ length: 121 }, (_, i) => i / 120).map((u, i) => `${i ? "L" : "M"}${cx(u).toFixed(1)},${cy(u).toFixed(1)}`).join("");
  const arc = (a: number, b: number) =>
    Array.from({ length: 21 }, (_, i) => a + ((b - a) * i) / 20).map((u, i) => `${i ? "L" : "M"}${cx(u).toFixed(1)},${cy(u).toFixed(1)}`).join("");
  const at = (Object.keys(SPOT) as Phase[]).map((p) => ({ p, names: coins.filter((c) => c.phase === p).map((c) => short(c.symbol)) })).filter((x) => x.names.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={phone ? "w-full sm:hidden" : "hidden w-full sm:block"} role="img" aria-label={`Market cycle. ${at.map((x) => `${x.names.join(", ")}: ${PHASES[x.p].name}`).join(". ")}`}>
      <path d={arc(0.05, 0.46)} stroke="var(--color-buy)" strokeOpacity="0.28" strokeWidth="16" fill="none" />
      <path d={arc(0.5, 0.88)} stroke="var(--color-sell)" strokeOpacity="0.28" strokeWidth="16" fill="none" />
      <path d={line} stroke="var(--color-text)" strokeWidth="2" fill="none" />
      <g className="fill-muted" fontSize={phone ? 27 : 15}>
        <text x={phone ? 4 : cx(0.13)} y={H - 6} textAnchor={phone ? "start" : "middle"}>Buy the value zone</text>
        <text x={cx(0.54)} y="26" textAnchor="middle">Sell in steps</text>
        <text x={W - 4} y={H - 6} textAnchor="end">Next cycle</text>
      </g>
      {at.map(({ p, names }) => {
        const x = cx(SPOT[p]), y = cy(SPOT[p]), label = names.join("  "), w = label.length * fs * 0.62 + 22, h = fs * 1.9;
        const top = p === "SDCA_SELL" ? y + 20 : y - h - 20;
        return (
          <g key={p}>
            <circle cx={x} cy={y} r="8" fill="var(--color-brass)" stroke="var(--color-ink)" strokeWidth="2" />
            <rect x={Math.max(4, x - w / 2)} y={top} width={w} height={h} rx="6" fill="var(--color-raised)" stroke="var(--color-brass)" />
            <text x={Math.max(4, x - w / 2) + w / 2} y={top + h * 0.68} textAnchor="middle" fontSize={fs} fontWeight="600" className="fill-text">{label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function CoinCard({ c, active, onPick }: { c: Coin; active: boolean; onPick: () => void }) {
  const ph = c.phase ? PHASES[c.phase as Phase] : null;
  return (
    <button onClick={onPick} aria-pressed={active} className={`rounded-md border px-4 py-3 text-left ${active ? "border-brass bg-raised" : "border-line hover:border-line-strong"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{c.name}</span>
        <span className="num text-sm text-muted">{fmtPrice(c.price)}</span>
      </div>
      {ph ? (
        <>
          <div className={`mt-1 text-base font-semibold ${tone(c.phase)}`}>{ph.name}</div>
          <p className="mt-1 text-sm">{ph.plan}.</p>
          <p className="num mt-2 text-xs text-muted">
            Score {fmtNum(c.score, 0)} of 100, trend {c.up ? "positive" : "negative"}, since {fmtDate(c.since)}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">{c.problem ?? "Waiting for the first reading."}</p>
      )}
      {ph && !c.problem && c.note && <p className="mt-2 text-xs text-brass">{c.note}</p>}
      {ph && c.problem && <p className="mt-2 text-xs text-sell">{c.problem}</p>}
    </button>
  );
}

/** A titled block. Folded on phones so the signals below stay within reach; always open on large screens. */
function More({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="-mt-px min-w-0 max-lg:-mx-4 max-lg:border-t max-lg:border-line max-lg:px-4">
      <h3 className="hidden font-semibold lg:block">{title}</h3>
      <h3 className="lg:hidden">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-12 w-full items-center justify-between text-left font-semibold">
          {title}
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m2 5 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </h3>
      <div className={open ? "pb-5 lg:pb-0" : "hidden lg:block"}>{children}</div>
    </section>
  );
}

/** Last year's price, coloured by what the rules said each day. */
function History({ c }: { c: Coin }) {
  const h = c.history ?? [];
  if (h.length < 30) return null;
  const w = 900, ht = 200, lo = Math.min(...h.map((d) => d.c)), hi = Math.max(...h.map((d) => d.c));
  const x = (i: number) => (i / (h.length - 1)) * w;
  const y = (v: number) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (ht - 16);
  const side = (p: string) => PHASES[p as Phase].bias;
  const runs: { from: number; to: number; bias: string }[] = [];
  h.forEach((d, i) => {
    const b = side(d.p), last = runs[runs.length - 1];
    if (last?.bias === b) last.to = i;
    else runs.push({ from: Math.max(0, i - 1), to: i, bias: b });
  });
  return (
    <figure>
      <h3 className="font-semibold">{c.name} over the last year</h3>
      <svg viewBox={`0 0 ${w} ${ht}`} preserveAspectRatio="none" className="mt-2 h-40 w-full sm:h-48" role="img" aria-label={`${c.name} price from ${fmtPrice(h[0].c)} to ${fmtPrice(h[h.length - 1].c)}, coloured by buy or stay-out phases`}>
        {runs.map((r) => (
          <polyline
            key={r.from + r.bias}
            points={h.slice(r.from, r.to + 1).map((d, k) => `${x(r.from + k).toFixed(1)},${y(d.c).toFixed(1)}`).join(" ")}
            fill="none" stroke={r.bias === "long" ? "var(--color-buy)" : "var(--color-sell)"} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <figcaption className="num mt-1 text-xs text-muted">
        <span className="flex justify-between gap-4">
          <span>{fmtDate(h[0].t)}<br />{fmtPrice(h[0].c)}</span>
          <span className="text-center">High {fmtPrice(hi)}<br />Low {fmtPrice(lo)}</span>
          <span className="text-right">{fmtDate(h[h.length - 1].t)}<br />{fmtPrice(h[h.length - 1].c)}</span>
        </span>
        <span className="mt-2 block"><span className="text-buy">Green</span> is a buy phase, <span className="text-sell">red</span> is sell or stay out.</span>
      </figcaption>
    </figure>
  );
}

function RankBar({ rank }: { rank: number }) {
  return (
    <div className="relative h-1.5 w-14 rounded-full sm:w-24 bg-gradient-to-r from-buy via-line-strong to-sell" aria-hidden="true">
      <div className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-text" style={{ left: `${Math.min(98, Math.max(2, rank))}%` }} />
    </div>
  );
}

const link = "inline-block py-1 underline decoration-line-strong underline-offset-4 hover:decoration-brass";

function Indicators({ c }: { c: Coin }) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-2 pr-2 font-medium">Indicator</th>
            <th className="px-2 py-2 text-right font-medium">Value</th>
            <th className="px-2 py-2 font-medium">Cheap to expensive</th>
            <th className="py-2 pl-2 font-medium">Reading</th>
          </tr>
        </thead>
        <tbody>
          {c.indicators.map((x) => {
            const info = INDICATORS[x.key as IndicatorKey];
            return (
              <tr key={x.key} className="border-t border-line/60">
                <td className="py-2 pr-2">
                  <a href={info.url} target="_blank" rel="noreferrer" className={link}>{info.name}</a>
                  {x.key === "nupl" && <span className="ml-2 text-xs text-brass">counts 3 times</span>}
                  <div className="hidden text-xs text-muted sm:block">{info.how}</div>
                </td>
                <td className="num px-2 py-2 text-right">{x.key === "dayshigher" ? (x.rank == null ? "—" : `${fmtNum(x.rank, 0)}%`) : fmtNum(x.value, 2)}</td>
                <td className="px-2 py-2">{x.rank != null && <RankBar rank={x.rank} />}</td>
                <td className="py-2 pl-2 sm:whitespace-nowrap">{x.rank != null ? scaleLabel(x.rank) : <span className="text-muted">No data today</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Readings({ data, onSave }: { data: CycleData; onSave: (key: string, label: string) => void }) {
  const now = useNow();
  const btc = data.coins.find((c) => c.symbol === "BTCUSDT");
  const fresh = data.readings.filter((r) => now - r.at < READING_DAYS * 86_400_000);
  const mine = fresh.length ? fresh.reduce((a, r) => a + (scaleScore(r.label) ?? 50), 0) / fresh.length : null;
  const gap = mine != null && btc?.score != null ? Math.abs(mine - btc.score) : null;
  return (
    <div className="min-w-0">
      <p className="mt-1 text-sm text-muted">
        These sites have no free data feed. Open the link, then record what the chart shows. Your readings are a second opinion on Bitcoin and don&apos;t change the signal.
      </p>
      <ul className="mt-3 space-y-3">
        {MANUAL.map((m) => {
          const r = data.readings.find((x) => x.key === m.key);
          const old = r && now - r.at >= READING_DAYS * 86_400_000;
          return (
            <li key={m.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <a href={m.url} target="_blank" rel="noreferrer" className={link}>{m.name}</a>
                {r && <span className={`block text-xs ${old ? "text-sell" : "text-muted"}`}>{old ? "Too old to count, check again. " : ""}Recorded {relTime(r.at, now)}</span>}
              </span>
              <select
                aria-label={`Your reading of ${m.name}`}
                value={r?.label ?? ""}
                onChange={(e) => onSave(m.key, e.target.value)}
                className="h-9 rounded-md border border-line bg-ink px-2 text-sm"
              >
                <option value="">Not recorded</option>
                {SCALE.map((s) => <option key={s}>{s}</option>)}
              </select>
            </li>
          );
        })}
      </ul>
      {gap != null && (
        <p className="mt-3 text-sm">
          Your readings average <span className="num font-semibold">{fmtNum(mine, 0)}</span> against Bitcoin&apos;s <span className="num font-semibold">{fmtNum(btc!.score, 0)}</span>.{" "}
          {gap <= 20 ? "They agree." : "They disagree, so take extra care."}
        </p>
      )}
    </div>
  );
}

const odds = (x: number) => (x < 0.01 ? "under 1%" : `${Math.round(x * 100)}%`);

/** How greedy or fearful the crypto market is. A second opinion only. */
function Mood({ m }: { m: NonNullable<CycleData["mood"]> }) {
  const now = useNow();
  const old = now - m.t > 3 * 86_400_000;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">Market mood</h3>
        <span className="num text-sm">{old ? <span className="text-muted">Out of date</span> : <><b>{m.value}</b><span className="text-muted"> / 100, {m.label.toLowerCase()}</span></>}</span>
      </div>
      {!old && (
        <div className="relative mt-2 h-1.5 rounded-full bg-gradient-to-r from-buy via-line-strong to-sell" aria-hidden="true">
          <span className="absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded bg-text" style={{ left: `${Math.min(99, Math.max(1, m.value))}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs text-muted">
        0 is extreme fear, 100 extreme greed. It doesn&apos;t change any signal. <a href="https://alternative.me/crypto/fear-and-greed-index/" target="_blank" rel="noreferrer" className={link}>Fear &amp; Greed Index by Alternative.me</a>, {fmtDate(m.t)}
      </p>
    </div>
  );
}

/** Five trend indicators scored +1 or -1 and averaged. A second opinion only. */
function TrendCheck({ v, up }: { v: number[]; up?: boolean }) {
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  const agrees = up === undefined || avg === 0 ? null : avg > 0 === up;
  return (
    <div className="min-w-0">
      <div className="mt-1 flex items-baseline justify-between gap-3 text-sm">
        <span>{v.filter((x) => x > 0).length} of {v.length} point up</span>
        <span className="num"><b>{avg > 0 ? "+" : ""}{avg.toFixed(1)}</b><span className="text-muted"> from -1 to +1</span></span>
      </div>
      <div className="relative mt-2 h-1.5 rounded-full bg-gradient-to-r from-sell via-line-strong to-buy" aria-hidden="true">
        <span className="absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded bg-text" style={{ left: `${Math.min(99, Math.max(1, (avg + 1) * 50))}%` }} />
      </div>
      <ul className="mt-3 text-sm">
        {VOTES.map((name, i) => (
          <li key={name} className="flex justify-between gap-3 border-t border-line/60 py-2">
            <span>{name}</span>
            <span className={`num ${v[i] > 0 ? "text-buy" : v[i] < 0 ? "text-sell" : "text-muted"}`}>{v[i] > 0 ? "+1" : v[i] < 0 ? "-1" : "0"}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted">
        {agrees === false && <span className="text-brass">Most of these disagree with the signal&apos;s own trend, so take extra care. </span>}
        The signal uses only the first line. In testing, averaging all five didn&apos;t clearly beat it.
      </p>
    </div>
  );
}

/** Return for the risk taken, side by side. Best Omega first. */
function RiskTable({ coins }: { coins: Coin[] }) {
  const rows = coins.filter((c) => c.ratios).sort((a, b) => b.ratios!.omega - a.ratios!.omega);
  if (!rows.length) return <p className="mt-1 text-sm text-muted">Not enough price history yet.</p>;
  return (
    <div className="min-w-0">
      <p className="mt-1 text-sm text-muted">
        Higher is better. Sharpe counts all swings as risk, Sortino only the falls, and Omega is all daily gains divided by all daily losses.
      </p>
      <div className="scrollbar-thin mt-2 overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="text-right text-xs text-muted">
              <th className="py-2 pr-2 text-left font-medium">Coin</th>
              <th className="px-2 py-2 font-medium">Omega</th>
              <th className="px-2 py-2 font-medium">Without its 10 best days</th>
              <th className="px-2 py-2 font-medium">Sortino</th>
              <th className="py-2 pl-2 font-medium">Sharpe</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.symbol} className="border-t border-line/60 text-right">
                <td className="py-2 pr-2 text-left">{short(c.symbol)}</td>
                <td className="px-2 py-2 font-semibold">{c.ratios!.omega.toFixed(2)}</td>
                <td className="px-2 py-2">{c.ratios!.omegaTrim.toFixed(2)}</td>
                <td className="px-2 py-2">{c.ratios!.sortino.toFixed(2)}</td>
                <td className="py-2 pl-2">{c.ratios!.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-muted">This is the past, not a forecast, and it doesn&apos;t change any signal. If a coin drops a lot without its 10 best days, a few lucky days made its score.</p>
    </div>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Backtest() {
  return (
    <div className="min-w-0">
      <p className="mt-1 text-sm text-muted">
        What each 1.00 saved weekly became, after 0.2% costs per trade. Averaged over all seven weekdays, because the day you buy on changes the result; the range is in brackets. Prices run to {fmtDate(Date.parse(backtest.test.btc.to))} ({fmtDate(Date.parse(backtest.test.sol.to))} for SOL).
      </p>
      <div className="scrollbar-thin mt-2 overflow-x-auto">
        <table className="num w-full text-xs sm:text-sm">
          <thead>
            <tr className="text-right text-xs text-muted">
              <th className="py-2 pr-2 text-left font-medium">Coin</th>
              <th className="px-2 py-2 font-medium">This plan</th>
              <th className="px-2 py-2 font-medium">Buy every week</th>
              <th className="px-2 py-2 font-medium">Same cash share, no timing</th>
              <th className="py-2 pl-2 font-medium">Worst fall, plan vs weekly</th>
            </tr>
          </thead>
          <tbody>
            {COINS.map((c) => {
              const t = backtest.test[c.id];
              return (
                <tr key={c.id} className="border-t border-line/60 text-right">
                  <td className="py-2 pr-2 text-left">{short(c.symbol)}</td>
                  <td className="px-2 py-2"><b>{t.plan.toFixed(2)}</b> <span className="whitespace-nowrap text-muted">({t.planLow.toFixed(2)}–{t.planHigh.toFixed(2)})</span></td>
                  <td className="px-2 py-2">{t.dca.toFixed(2)}</td>
                  <td className="px-2 py-2">{t.mix.toFixed(2)}</td>
                  <td className="py-2 pl-2">{pct(t.planDrop)} vs {pct(t.dcaDrop)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-muted">
        On {backtest.wide.coins} other coins the plan averaged {backtest.wide.plan.toFixed(2)}, buying every week {backtest.wide.dca.toFixed(2)}, and the same cash share with no timing{" "}
        {backtest.wide.mix.toFixed(2)}. So expect smaller falls from holding cash, not better timing: any strong result above may be luck. Before 2022, in mostly rising markets, the plan averaged
        {" "}{backtest.wide.before.plan.toFixed(2)} against {backtest.wide.before.dca.toFixed(2)} for buying every week. Going short lost money on all four coins, so &ldquo;sell&rdquo; and &ldquo;stay out&rdquo; mean be in cash.
      </p>
      <h4 className="mt-4 text-sm font-semibold">Skill or luck?</h4>
      <p className="mt-1 text-sm text-muted">
        We moved the plan&apos;s buy and sell periods to random dates {luck.runs.toLocaleString("en-US")} times. Random dates did at least as well {odds(luck.four.asGood)} of the time on
        these four coins together ({COINS.map((c) => `${short(c.symbol)} ${odds(luck.four.each[c.id])}`).join(", ")}), and {odds(luck.others.asGood)} on {luck.others.coins} other coins. Below 5% would
        suggest skill, so this is a hint, not proof, and the rules were partly chosen on these same years.
      </p>
    </div>
  );
}

export function CycleView({ data, onSave }: { data: CycleData | null; onSave: (key: string, label: string) => void }) {
  const [picked, setPicked] = useState("BTCUSDT");
  if (!data) return <section className="h-64 animate-pulse rounded-lg border border-line bg-panel" aria-label="Loading cycle signals" />;
  const coin = data.coins.find((c) => c.symbol === picked) ?? data.coins[0];
  return (
    <section className="rounded-lg border border-line bg-panel" aria-label="DCA cycle signals">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="font-semibold">Where each coin is in the cycle</h2>
        {coin?.asOf && <span className="text-xs text-muted">Daily close of {fmtDate(coin.asOf)}, from {coin.sources.join(", ")}</span>}
      </div>
      {!data.coins.length ? (
        <p className="px-4 py-10 text-center text-sm text-muted">The first cycle reading is being calculated. It refreshes every hour.</p>
      ) : (
        <div className="space-y-6 px-4 py-4">
          <div className="mx-auto max-w-4xl"><Curve coins={data.coins} /><Curve coins={data.coins} phone /></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {data.coins.map((c) => <CoinCard key={c.symbol} c={c} active={c.symbol === coin.symbol} onPick={() => setPicked(c.symbol)} />)}
          </div>
          {data.mood && <Mood m={data.mood} />}
          <History c={coin} />
          <div className="lg:space-y-6 max-lg:-mb-4">
          {coin.indicators.length > 0 && (
            <More title={`${coin.name} indicators`}>
              <Indicators c={coin} />
              {coin.symbol !== "BTCUSDT" && <p className="mt-2 text-sm text-muted">The links open the Bitcoin charts from your sheet. {coin.name}&apos;s own numbers are used here.</p>}
            </More>
          )}
          {coin.votes && <More title={`${coin.name} trend check`}><TrendCheck v={coin.votes} up={coin.up} /></More>}
          <More title="Return for risk, last four years"><RiskTable coins={data.coins} /></More>
          <div className="grid lg:grid-cols-2 lg:gap-8 lg:border-t lg:border-line lg:pt-5">
            <More title="Backtest, 2022 to 2026"><Backtest /></More>
            <More title="Three to check yourself"><Readings data={data} onSave={onSave} /></More>
          </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function CyclePanel() {
  const data = useQuery(api.cycle.crypto, {});
  const save = useMutation(api.cycle.saveReading);
  return <CycleView data={data ?? null} onSave={(key, label) => void save({ key, label })} />;
}
