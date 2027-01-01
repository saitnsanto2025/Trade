"use client";

import { useAction, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { fmtPct, relTime } from "@/lib/format";
import { convert, findMoney, flagOf, fmtAmount, kesPer, readAmount, type Money, type Point, type Range } from "@/lib/fx";
import { useNow } from "./TicketPanel";

const POPULAR = ["USD", "EUR", "GBP", "UGX", "TZS", "RWF", "ETB", "ZAR", "AED", "CNY", "INR"];
const RANGE_LABEL: Record<Range, string> = { "1m": "1 month", "3m": "3 months", "1y": "1 year" };
const SAVED = "currency-tab";
const day = (d: string, year = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" });

function saved() {
  try {
    return localStorage.getItem(SAVED) ?? "USD";
  } catch {
    return "USD";
  }
}

/** A number whose digits roll to their new value. */
function Rolling({ text }: { text: string }) {
  const chars = [...text];
  return (
    <>
      <span className="sr-only" aria-live="polite">{text}</span>
      <span aria-hidden="true" className="num inline-flex leading-none">
        {chars.map((c, i) => {
          // Counted from the right, so the last digit stays the last digit as the number grows.
          const key = chars.length - i;
          return /\d/.test(c) ? (
            <span key={`d${key}`} className="fx-digit"><span style={{ transform: `translateY(-${Number(c)}em)` }}>{"0123456789".split("").map((d) => <span key={d}>{d}</span>)}</span></span>
          ) : <span key={`s${key}${c}`}>{c}</span>;
        })}
      </span>
    </>
  );
}

function Flag({ code, big }: { code: string; big?: boolean }) {
  const flag = flagOf(code);
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-raised ${big ? "h-11 w-11 text-2xl" : "h-9 w-9 text-lg"}`}>
      {flag ?? <span className="text-2xs font-semibold text-muted">{code}</span>}
    </span>
  );
}

/** The last month, quarter or year of one currency against the shilling. */
function History({ m, kes }: { m: Money; kes: Money }) {
  const load = useAction(api.fx.history);
  const [range, setRange] = useState<Range>("3m");
  const [got, setGot] = useState<Record<string, Point[] | null>>({});
  const [at, setAt] = useState<number | null>(null);
  const weak = kesPer(m, kes) < 1;
  const key = `${m.code} ${range} ${m.date}`;
  const has = key in got;
  useEffect(() => {
    if (has) return;
    let on = true;
    load({ code: m.code, range, weak }).catch(() => null).then((p) => on && setGot((g) => ({ ...g, [key]: p })));
    return () => { on = false; };
  }, [has, key, load, m.code, range, weak]);

  const points = got[key];
  const lows = points?.length ? points.map((p) => p.kes) : [0];
  const min = Math.min(...lows), max = Math.max(...lows);
  const x = (i: number) => (i / Math.max(1, (points?.length ?? 1) - 1)) * 100;
  const y = (v: number) => (max === min ? 50 : 92 - ((v - min) / (max - min)) * 84);
  const line = points?.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(p.kes).toFixed(2)}`).join("");
  const shown = points?.[Math.min(at ?? points.length - 1, points.length - 1)];
  const change = points && points.length > 1 ? (points[points.length - 1].kes / points[0].kes - 1) * 100 : null;
  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3">
        <h2 className="font-semibold">Shillings for 1 {m.code}</h2>
        <div role="radiogroup" aria-label="Period" className="flex rounded-md border border-line p-0.5">
          {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
            <button key={r} role="radio" aria-checked={range === r} onClick={() => { setRange(r); setAt(null); }} className={`rounded px-2.5 py-1 text-sm font-semibold transition-colors ${range === r ? "bg-raised text-text" : "text-muted hover:text-text"}`}>
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      {points && points.length > 1 && shown ? (
        <>
          <p className="num min-h-10 px-4 pt-1 text-sm text-muted">
            <span className="font-semibold text-text">KES {fmtAmount(shown.kes)}</span> on {day(shown.date)}
            {at === null && change !== null && (Math.abs(change) < 0.05 ? `. Little changed in ${RANGE_LABEL[range]}.` : `. The shilling is ${change > 0 ? "weaker" : "stronger"}: this costs ${fmtPct(Math.abs(change), 1)} ${change > 0 ? "more" : "less"} than ${RANGE_LABEL[range]} ago.`)}
          </p>
          <div
            className="relative mx-4 h-40 touch-pan-y"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              setAt(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - box.left) / box.width) * (points.length - 1)))));
            }}
            onPointerLeave={() => setAt(null)}
          >
            <svg key={key} viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`KES for 1 ${m.code}, from ${fmtAmount(points[0].kes)} on ${day(points[0].date)} to ${fmtAmount(points[points.length - 1].kes)} on ${day(points[points.length - 1].date)}`} className="fx-draw h-full w-full overflow-visible">
              <path d={`${line}L100 100L0 100Z`} className="fill-brass/10" />
              <path d={line} fill="none" className="stroke-brass" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {at !== null && <span aria-hidden="true" className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${x(at)}%` }} />}
            <span aria-hidden="true" className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brass ring-4 ring-brass/20" style={{ left: `${x(at ?? points.length - 1)}%`, top: `${y(shown.kes)}%` }} />
          </div>
          <div className="num flex justify-between px-4 pt-2 pb-3 text-xs text-muted"><span>{day(points[0].date)}</span><span>Low {fmtAmount(min)}, high {fmtAmount(max)}</span><span>{day(points[points.length - 1].date)}</span></div>
        </>
      ) : (
        <div className="grid h-56 place-items-center px-4 text-center text-muted">
          {has ? <p>{points === null ? "The history couldn't be loaded. The calculator still works." : "No history is published for this currency."}</p> : <div className="fx-wait h-32 w-full rounded-md" role="status" aria-label="Loading the history" />}
        </div>
      )}
    </section>
  );
}

export function CurrencyPanel() {
  const data = useQuery(api.fx.rates, {});
  const check = useAction(api.fx.checkNow);
  const now = useNow();
  const [opened] = useState(() => Date.now());
  const [code, setCode] = useState(saved);
  const [fromKes, setFromKes] = useState(false);
  const [text, setText] = useState("100");
  const [typing, setTyping] = useState(false);
  const [turns, setTurns] = useState(0);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const kes = data?.list.find((m) => m.code === "KES");
  const others = useMemo(() => {
    const rank = (c: string) => (POPULAR.indexOf(c) + 1 || 99);
    return (data?.list ?? []).filter((m) => m.code !== "KES").sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name));
  }, [data]);
  const hits = useMemo(() => findMoney(others, find), [others, find]);
  const m = others.find((x) => x.code === code) ?? others.find((x) => x.code === "USD");

  async function checkNow() {
    setBusy(true);
    setFailed(!(await check({}).catch(() => false)));
    setBusy(false);
  }
  function pick(c: string) {
    setCode(c);
    try {
      localStorage.setItem(SAVED, c);
    } catch { /* private window: it just isn't remembered */ }
    top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  if (data === undefined) return <main className="mx-auto max-w-[1300px] px-4 py-8 text-muted lg:px-6">Opening…</main>;
  if (!data || !kes || !m) {
    return (
      <main className="mx-auto max-w-[1300px] px-4 py-8 lg:px-6">
        <h1 className="text-2xl font-semibold">Currency</h1>
        <p className="mt-2 text-muted">{failed ? "The rates couldn't be loaded. Try again in a few minutes." : "The first rates haven't come in yet."}</p>
        <button onClick={() => void checkNow()} disabled={busy} className="mt-4 rounded-md bg-brass px-4 py-2 font-semibold text-ink disabled:opacity-60">{busy ? "Getting the rates…" : "Get the rates now"}</button>
      </main>
    );
  }

  const amount = readAmount(text);
  const result = fmtAmount(convert(amount ?? 0, m, kes, fromKes));
  const from = fromKes ? kes : m;
  const to = fromKes ? m : kes;
  const late = now - data.checkedAt > 2 * 3_600_000;
  const side = (x: Money, label: string, slide: string) => (
    <div key={`${x.code}${turns}`} className={`flex min-w-0 items-center gap-3 ${slide}`}>
      <Flag code={x.code} big />
      <span className="min-w-0">
        <span className="block text-sm text-muted">{label}</span>
        {x.code === "KES" ? <span className="block truncate font-semibold">KES, Kenyan shilling</span> : (
          <button onClick={() => search.current?.focus()} className="flex max-w-full items-center gap-1.5 text-left font-semibold hover:text-brass" title="Choose another currency">
            <span className="truncate">{x.code}, {x.name}</span><span aria-hidden="true" className="text-brass">▾</span>
          </button>
        )}
      </span>
    </div>
  );

  return (
    <main className="mx-auto max-w-[1300px] space-y-5 px-4 py-6 lg:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Currency</h1>
          <p className="mt-1 text-muted">Shillings to any of {others.length} currencies, and back.</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span className="flex items-center gap-2"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${late ? "bg-faint" : "fx-live bg-brass"}`} />Checked {relTime(data.checkedAt, now)}</span>
          <button onClick={() => void checkNow()} disabled={busy} className="rounded-md border border-line px-3 py-1.5 font-semibold text-text hover:border-line-strong disabled:opacity-60">{busy ? "Checking…" : "Check now"}</button>
        </div>
      </div>
      {(late || failed) && <p role="alert" className="rounded-lg border border-brass/60 bg-brass-soft px-4 py-3">New rates can&apos;t be reached right now. These are the last ones that came in.</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <section ref={top} className="fx-in @container scroll-mt-20 overflow-hidden rounded-lg border border-line bg-panel" aria-label="Calculator">
            <div className="px-4 pt-4 pb-7 sm:px-6">
              {side(from, "You have", "fx-from-below")}
              <input
                aria-label={`Amount in ${from.code}`} inputMode="decimal" autoComplete="off" value={typing || amount === null ? text : amount.toLocaleString("en-US", { maximumFractionDigits: 8 })}
                onFocus={(e) => { setTyping(true); e.target.select(); }} onBlur={() => setTyping(false)} onChange={(e) => setText(e.target.value)}
                className="num fx-amount mt-3 w-full border-b-2 border-line bg-transparent pb-2 font-semibold outline-none transition-colors focus:border-brass"
              />
              {amount === null && text.trim() !== "" && <p role="alert" className="mt-2 text-sm text-brass">Type an amount using numbers only, like 1,500.</p>}
            </div>
            <div className="relative border-t border-line bg-ink/40 px-4 pt-7 pb-5 sm:px-6">
              <button onClick={() => { setFromKes(!fromKes); setTurns(turns + 1); }} aria-label={`Swap: ${to.code} to ${from.code}`} className="absolute -top-6 right-5 grid h-12 w-12 place-items-center rounded-full bg-brass text-ink shadow-lg transition-transform duration-200 hover:scale-105 active:scale-95">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-500 ease-out" style={{ transform: `rotate(${turns * 180}deg)` }}>
                  <path d="M8 4v16M8 20l-4-4M8 20l4-4M16 20V4M16 4l-4 4M16 4l4 4" />
                </svg>
              </button>
              {side(to, "You get", "fx-from-above")}
              <div className="mt-4 overflow-x-auto pb-1 font-semibold text-brass no-scrollbar" style={{ fontSize: `clamp(1rem, ${Math.min(10, 125 / result.length)}cqw, 2.75rem)` }}><Rolling text={result} /></div>
              <p className="num mt-4 text-sm text-muted">1 {m.code} = KES {fmtAmount(kesPer(m, kes))}<span className="mx-2 text-faint">|</span>KES 1 = {fmtAmount(1 / kesPer(m, kes))} {m.code}</p>
              <p className="mt-1 text-sm text-muted">Rate published {day(m.date < kes.date ? m.date : kes.date)}</p>
            </div>
          </section>
          <History m={m} kes={kes} />
        </div>

        <section className="fx-in min-w-0 rounded-lg border border-line bg-panel" aria-label="All currencies" style={{ animationDelay: "80ms" }}>
          <div className="border-b border-line p-4">
            <input ref={search} type="search" aria-label="Find a currency or country" placeholder="Find a currency or country" value={find} onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { pick(hits[0].code); setFind(""); e.currentTarget.blur(); } }}
              className="w-full scroll-mt-24 rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass" />
          </div>
          <ul className="scrollbar-thin lg:max-h-[38rem] lg:overflow-y-auto">
            {hits.map((x, i) => (
              <li key={x.code} className="fx-in border-b border-line/50 last:border-b-0" style={{ animationDelay: `${Math.min(i, 14) * 25}ms` }}>
                <button onClick={() => { pick(x.code); setFind(""); }} aria-pressed={x.code === m.code} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${x.code === m.code ? "bg-brass-soft" : "hover:bg-raised"}`}>
                  <Flag code={x.code} />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{x.code}</span><span className="block truncate text-sm text-muted">{x.name}</span></span>
                  {/* Keyed by the rate, so a new one lights up as it arrives. */}
                  <span key={x.rate} className={`num shrink-0 rounded px-1 text-right ${data.changedAt > opened ? "fx-new" : ""}`}>
                    <span className="block">KES {fmtAmount(kesPer(x, kes))}</span>
                    <span className="block text-sm text-muted">for 1</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!hits.length && <p className="px-4 py-6 text-muted">No currency or country matches that.</p>}
        </section>
      </div>

      <p className="max-w-prose text-sm text-muted">
        These are middle rates, mostly from central banks. Your bank, M-Pesa or a forex bureau adds its own margin, so you&apos;ll pay a little more or get a little less. New rates are looked for every 15 minutes, but central banks rarely publish at weekends and on holidays.
      </p>
      <p className="text-xs text-faint">
        {data.backup ? <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Rates By Exchange Rate API</a> : <>Exchange rates: <a href="https://frankfurter.dev" target="_blank" rel="noreferrer" className="underline">Frankfurter</a></>}
      </p>
    </main>
  );
}
