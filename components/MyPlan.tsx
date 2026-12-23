"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { PHASES } from "@/lib/cycle/assets";
import { MARKET_LABEL, fmtDate, fmtMoney, fmtNum, fmtPct, fmtPrice } from "@/lib/format";
import { useNow } from "./TicketPanel";

type Plans = NonNullable<FunctionReturnType<typeof api.plans.mine>>;
export type PlanRow = Plans[number];
type Choice = NonNullable<FunctionReturnType<typeof api.plans.choices>>[number];
export type PlanActions = {
  save: (a: { key: string; weekly: number; startCash?: number; startUnits?: number }) => Promise<unknown>;
  record: (a: { id: PlanRow["id"]; saved: number; bought: number; sold: number; price: number; fee: number }) => Promise<unknown>;
  undo: (id: PlanRow["id"]) => Promise<unknown>;
  remove: (id: PlanRow["id"]) => Promise<unknown>;
};

const input = "num h-10 w-full rounded-md border border-line bg-ink px-2.5 outline-none focus:border-brass";
const primary = "h-10 rounded-md bg-brass px-4 text-sm font-semibold text-ink disabled:opacity-50";
const quiet = "h-10 rounded-md border border-line px-4 text-sm font-semibold hover:border-line-strong";
const textLink = "text-muted underline decoration-line-strong underline-offset-4 hover:text-text";
const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^[\s\S]*Uncaught Error: /, "").split("\n")[0] : String(e));
const short = (s: string) => s.replace("USDT", "");

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy, error,
    run: async (f: () => Promise<unknown>, then?: () => void) => {
      setBusy(true); setError(null);
      try { await f(); then?.(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
    },
  };
}

function Num({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-semibold">{label}</span>
      <input inputMode="decimal" type="number" min={0} step="any" value={value} onChange={(e) => onChange(e.target.value)} className={`mt-1 ${input}`} />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

function AddPlan({ choices, taken, act, onDone }: { choices: Choice[]; taken: Set<string>; act: PlanActions; onDone: () => void }) {
  const free = choices.filter((c) => !taken.has(c.key));
  const [key, setKey] = useState(free[0]?.key ?? "");
  const [weekly, setWeekly] = useState("");
  const [cash, setCash] = useState("");
  const [units, setUnits] = useState("");
  const { busy, error, run } = useRun();
  const c = free.find((x) => x.key === key);
  if (!free.length) return <p className="text-sm text-muted">There is nothing else to add yet.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => act.save({ key, weekly: Number(weekly || 0), startCash: Number(cash || 0), startUnits: Number(units || 0) }), onDone);
      }}
      className="rounded-md border border-line bg-raised/40 p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="block text-sm">
          <span className="font-semibold">Coin or stock</span>
          <select value={key} onChange={(e) => setKey(e.target.value)} className={`mt-1 ${input}`}>
            {(["crypto", "us", "nse"] as const).map((m) => {
              const list = free.filter((x) => x.market === m);
              return list.length ? (
                <optgroup key={m} label={MARKET_LABEL[m]}>
                  {list.map((x) => <option key={x.key} value={x.key}>{short(x.symbol)}, {x.name}</option>)}
                </optgroup>
              ) : null;
            })}
          </select>
        </label>
        <Num label={`Save each week (${c?.currency ?? ""})`} value={weekly} onChange={setWeekly} />
        <Num label={`Cash set aside now (${c?.currency ?? ""})`} value={cash} onChange={setCash} hint="Optional" />
        <Num label={`${c ? short(c.symbol) : "Units"} you own now`} value={units} onChange={setUnits} hint="Optional" />
      </div>
      {error && <p className="mt-3 text-sm text-sell">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button className={primary} disabled={busy || !(Number(weekly) > 0)}>Add plan</button>
        <button type="button" className={quiet} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function Record({ p, act, onDone }: { p: PlanRow; act: PlanActions; onDone: () => void }) {
  const selling = (p.order?.sell ?? 0) > 0;
  const [amount, setAmount] = useState(String(selling ? p.order!.sell : (p.order?.buy ?? 0)));
  const [price, setPrice] = useState(String(p.price ?? ""));
  const [fee, setFee] = useState("0");
  const { busy, error, run } = useRun();
  return (
    <form
      className="mt-3 rounded-md border border-line bg-raised/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const a = Number(amount || 0);
        void run(() => act.record({ id: p.id, saved: p.weekly, bought: selling ? 0 : a, sold: selling ? a : 0, price: Number(price), fee: Number(fee || 0) }), onDone);
      }}
    >
      <div className="grid grid-cols-[1fr_1.3fr_0.8fr] gap-2">
        <Num label={selling ? "Sold for" : "Spent"} value={amount} onChange={setAmount} />
        <Num label="Price" value={price} onChange={setPrice} />
        <Num label="Fee" value={fee} onChange={setFee} />
      </div>
      <p className="mt-2 text-xs text-muted">This also adds the week&apos;s saving of {fmtMoney(p.weekly, p.currency)} to the plan.</p>
      {error && <p className="mt-2 text-sm text-sell">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy || !(Number(price) > 0)}>Save</button>
        <button type="button" className={quiet} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function PlanCard({ p, act }: { p: PlanRow; act: PlanActions }) {
  const [recording, setRecording] = useState(false);
  const [open, setOpen] = useState(false);
  const [weekly, setWeekly] = useState(String(p.weekly));
  const [confirm, setConfirm] = useState(false);
  const { busy, error, run } = useRun();
  const ph = p.phase ? PHASES[p.phase] : null;
  const px = p.price ?? 0;
  const worth = p.cash + p.units * px;
  const gain = p.putIn > 0 ? (worth / p.putIn - 1) * 100 : null;
  const everyWeek = p.everyWeekUnits * px;
  const o = p.order;
  const nothing = o && o.buy === 0 && o.sell === 0;
  const save = () => act.record({ id: p.id, saved: p.weekly, bought: 0, sold: 0, price: px, fee: 0 });

  return (
    <article className="min-w-0 rounded-md border border-line px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="truncate font-semibold">{p.name}</h3>
        <span className={`shrink-0 text-sm font-semibold ${ph ? (ph.side === "buy" ? "text-buy" : "text-sell") : "text-muted"}`}>{ph?.name ?? "No signal"}</span>
      </div>

      <div className="mt-3">
        <div className="text-sm text-muted">{p.done ? "Done this week" : "This week"}</div>
        {p.done ? (
          <div className="text-lg font-semibold">
            {p.done.sold > 0 ? `Sold ${fmtMoney(p.done.sold, p.currency)}` : p.done.bought > 0 ? `Bought ${fmtMoney(p.done.bought, p.currency)}` : "Saved the cash"}
          </div>
        ) : !o ? (
          <>
            <div className="text-lg font-semibold">Keep the cash</div>
            <p className="text-sm text-muted">{p.problem}</p>
          </>
        ) : (
          <>
            <div className={`num text-2xl font-semibold ${o.sell > 0 ? "text-sell" : o.buy > 0 ? "text-buy" : ""}`}>
              {o.sell > 0 ? `Sell ${fmtMoney(o.sell, p.currency)}` : o.buy > 0 ? `Buy ${fmtMoney(o.buy, p.currency)}` : "Buy nothing"}
            </div>
            <p className="num text-sm text-muted">
              {nothing ? `Put this week's ${fmtMoney(p.weekly, p.currency)} aside.` : `About ${fmtNum((o.sell || o.buy) / px, p.market === "crypto" ? 6 : 2)} ${short(p.symbol)} at ${fmtPrice(px)}`}
            </p>
          </>
        )}
      </div>

      {recording ? (
        <Record p={p} act={act} onDone={() => setRecording(false)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!p.done && o && !nothing && <button className={primary} onClick={() => setRecording(true)}>I did this</button>}
          {!p.done && px > 0 && (
            <button className={nothing || !o ? primary : quiet} disabled={busy} onClick={() => void run(save)}>
              {nothing || !o ? "I saved it" : "I only saved"}
            </button>
          )}
          <button className={quiet} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide details" : "Details"}</button>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-sell">{error}</p>}

      <dl className="num mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
        <div><dt className="text-xs text-muted">Put in</dt><dd className="font-semibold">{fmtNum(p.putIn, 2)}</dd></div>
        <div>
          <dt className="text-xs text-muted">Worth now</dt>
          <dd className="font-semibold">{fmtNum(worth, 2)} {gain != null && <span className={gain >= 0 ? "text-buy" : "text-sell"}>{fmtPct(gain, 1, true)}</span>}</dd>
        </div>
        <div><dt className="text-xs text-muted">Cash reserve</dt><dd className="font-semibold">{fmtNum(p.cash, 2)}</dd></div>
      </dl>

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3 text-sm">
          <p className="num text-muted">
            You own {fmtNum(p.units, 6)} {short(p.symbol)}. Had you put everything in straight away each week, it would be worth {fmtNum(everyWeek, 2)}, before fees.
          </p>
          {p.entries.length > 0 && (
            <table className="num w-full text-xs">
              <thead>
                <tr className="text-right text-muted">
                  <th className="py-1 text-left font-medium">Week of</th>
                  <th className="py-1 font-medium">Bought</th>
                  <th className="py-1 font-medium">Sold</th>
                  <th className="py-1 font-medium">Price</th>
                </tr>
              </thead>
              <tbody>
                {p.entries.map((e) => (
                  <tr key={e.id} className="border-t border-line/60 text-right">
                    <td className="py-1.5 text-left">{fmtDate(e.week)}</td>
                    <td>{e.bought ? fmtNum(e.bought, 2) : "—"}</td>
                    <td>{e.sold ? fmtNum(e.sold, 2) : "—"}</td>
                    <td>{fmtPrice(e.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex items-end gap-2">
            <div className="flex-1"><Num label={`Save each week (${p.currency})`} value={weekly} onChange={setWeekly} /></div>
            <button className={quiet} disabled={busy || Number(weekly) === p.weekly} onClick={() => void run(() => act.save({ key: p.key, weekly: Number(weekly || 0) }))}>Update</button>
          </div>
          <div className="flex flex-wrap gap-4">
            {p.weeks > 0 && <button className={textLink} disabled={busy} onClick={() => void run(() => act.undo(p.id))}>Undo last record</button>}
            {confirm ? (
              <span className="flex gap-3">
                <button className="text-sell underline underline-offset-4" onClick={() => void run(() => act.remove(p.id))}>Delete plan and its records</button>
                <button className={textLink} onClick={() => setConfirm(false)}>Keep it</button>
              </span>
            ) : (
              <button className={textLink} onClick={() => setConfirm(true)}>Delete plan</button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export function MyPlanView({ plans, choices, act }: { plans: PlanRow[] | null; choices: Choice[] | null; act: PlanActions }) {
  const [adding, setAdding] = useState(false);
  if (!plans) return <section className="h-40 animate-pulse rounded-lg border border-line bg-panel" aria-label="Loading your plan" />;
  const totals = new Map<string, { putIn: number; worth: number; cash: number }>();
  for (const p of plans) {
    const t = totals.get(p.currency) ?? { putIn: 0, worth: 0, cash: 0 };
    t.putIn += p.putIn; t.cash += p.cash; t.worth += p.cash + p.units * (p.price ?? 0);
    totals.set(p.currency, t);
  }
  return (
    <section className="rounded-lg border border-line bg-panel" aria-label="My DCA plan">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">My DCA plan</h2>
          {[...totals].map(([c, t]) => (
            <p key={c} className="num text-sm text-muted">{fmtMoney(t.putIn, c)} put in, worth {fmtMoney(t.worth, c)}, of which {fmtMoney(t.cash, c)} is cash</p>
          ))}
        </div>
        {!adding && plans.length > 0 && <button className={quiet} onClick={() => setAdding(true)}>Add a plan</button>}
      </div>
      <div className="space-y-4 px-4 py-4">
        {adding && choices && <AddPlan choices={choices} taken={new Set(plans.map((p) => p.key))} act={act} onDone={() => setAdding(false)} />}
        {!plans.length && !adding && (
          <div className="py-6 text-center">
            <p className="mx-auto max-w-md text-sm text-muted">Say how much you save each week, and get the exact amount to buy or sell. A reminder comes every Monday morning.</p>
            <button className={`mt-4 ${primary}`} onClick={() => setAdding(true)}>Add a plan</button>
          </div>
        )}
        {plans.length > 0 && (
          <>
            <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">{plans.map((p) => <PlanCard key={p.id} p={p} act={act} />)}</div>
            <p className="text-xs text-faint">This only keeps records. Nothing is bought or sold for you.</p>
          </>
        )}
      </div>
    </section>
  );
}

export function MyPlan() {
  const now = useNow();
  const plans = useQuery(api.plans.mine, { now: Math.floor(now / 3_600_000) * 3_600_000 });
  const choices = useQuery(api.plans.choices, {});
  const save = useMutation(api.plans.save);
  const record = useMutation(api.plans.record);
  const undo = useMutation(api.plans.undo);
  const remove = useMutation(api.plans.remove);
  return <MyPlanView plans={plans ?? null} choices={choices ?? null} act={{ save, record, undo: (id) => undo({ id }), remove: (id) => remove({ id }) }} />;
}
