"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { fillNote } from "@/lib/cycle/liquidity";
import { PHASES } from "@/lib/cycle/assets";
import { MARKET_LABEL, fmtDate, fmtMoney, fmtNum, fmtPct, fmtPrice } from "@/lib/format";
import { PriceCredit } from "./PriceCredit";
import { useNow } from "./TicketPanel";

type Plans = NonNullable<FunctionReturnType<typeof api.plans.mine>>;
export type PlanRow = Plans[number];
type Choice = NonNullable<FunctionReturnType<typeof api.plans.choices>>[number];
export type PlanActions = {
  save: (a: { key: string; weekly: number; startCash?: number; startUnits?: number }) => Promise<unknown>;
  record: (a: { id: PlanRow["id"]; kind: "buy" | "sell" | "skip" | "fix" | "split"; money: number; units: number }) => Promise<unknown>;
  undo: (id: PlanRow["id"]) => Promise<unknown>;
  remove: (id: PlanRow["id"]) => Promise<unknown>;
};

const input = "num h-10 w-full rounded-md border border-line bg-ink px-2.5 outline-none focus:border-brass";
const primary = "h-10 rounded-md bg-brass px-4 text-sm font-semibold text-ink disabled:opacity-50";
const quiet = "h-10 rounded-md border border-line px-4 text-sm font-semibold hover:border-line-strong";
const textLink = "py-1.5 text-muted underline decoration-line-strong underline-offset-4 hover:text-text";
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

const digits = (p: PlanRow) => (p.market === "crypto" ? 8 : 4);
const trim = (x: number, d: number) => String(Number(x.toFixed(d)));

/** Records a real trade, or corrects the balances. Starts from this week's order. */
function Record({ p, kind, act, onDone }: { p: PlanRow; kind: "buy" | "sell" | "fix"; act: PlanActions; onDone: () => void }) {
  const px = p.price ?? 0;
  const o = p.order;
  const units0 = kind === "buy" ? (o && px ? o.buy / px : 0) : kind === "sell" ? (o?.sellUnits || p.units) : p.units;
  const money0 = kind === "buy" ? (o?.buy ?? 0) : kind === "sell" ? units0 * px : p.cash;
  const [money, setMoney] = useState(trim(money0, 2));
  const [units, setUnits] = useState(trim(units0, digits(p)));
  const [split, setSplit] = useState(false);
  const { busy, error, run } = useRun();
  const name = short(p.symbol);
  const all = kind === "sell" && Number(units) >= Number(trim(p.units, digits(p)));
  return (
    <form
      className="mt-3 rounded-md border border-line bg-raised/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        // Typing back a rounded full holding means all of it.
        void run(async () => {
          let n = all ? p.units : Number(units || 0);
          if (kind === "fix") {
            if (trim(n, digits(p)) === trim(p.units, digits(p))) n = p.units;
            else if (split && p.units > 0) {
              await act.record({ id: p.id, kind: "split", money: 0, units: n / p.units });
            }
          }
          await act.record({ id: p.id, kind, money: Number(money || 0), units: n });
        }, onDone);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Num label={kind === "buy" ? `Paid (${p.currency})` : kind === "sell" ? `Received (${p.currency})` : `Cash now (${p.currency})`} value={money} onChange={setMoney} />
        <Num label={kind === "buy" ? `${name} you got` : kind === "sell" ? `${name} sold` : `${name} you own`} value={units} onChange={setUnits} />
      </div>
      <p className="mt-2 text-xs text-muted">
        {kind === "buy" ? "Copy both from your receipt. Include fees in the amount paid."
          : kind === "sell" ? `Copy both from your receipt, after fees.${all ? " This is everything you hold." : ""}`
            : `Enter what you really have. Include this week's ${fmtMoney(p.weekly, p.currency)} in the cash if you have it.`}
      </p>
      {kind === "fix" && p.market !== "crypto" && p.units > 0 && (
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} className="h-4 w-4 accent-brass" />
          The share count changed because of a split or bonus issue
        </label>
      )}
      {error && <p className="mt-2 text-sm text-sell">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy}>Save</button>
        <button type="button" className={quiet} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

const KIND = { buy: "Bought", sell: "Sold", skip: "Did nothing", fix: "Corrected", split: "Split" } as const;

/** The stored prices were restated, so the number of shares probably changed too. */
function Split({ p, act }: { p: PlanRow; act: PlanActions }) {
  const [units, setUnits] = useState(trim(p.units * (p.split ?? 1), 2));
  const { busy, error, run } = useRun();
  return (
    <form
      className="mt-3 rounded-md border border-brass/50 bg-brass-soft p-3"
      onSubmit={(e) => { e.preventDefault(); void run(() => act.record({ id: p.id, kind: "split", money: 0, units: p.units > 0 ? Number(units) / p.units : (p.split ?? 1) })); }}
    >
      <p className="text-sm">
        <b>Did {short(p.symbol)} split or issue bonus shares?</b> Its past prices changed by a factor of about {fmtNum(p.split, 2)}. There is no order until you confirm
        {p.units > 0 ? ". Check the number with your broker." : "."}
      </p>
      {p.units > 0 && <div className="mt-2 max-w-52"><Num label={`${short(p.symbol)} you own now`} value={units} onChange={setUnits} /></div>}
      {error && <p className="mt-2 text-sm text-sell">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy}>{p.units > 0 ? "Use this number" : "Yes, it did"}</button>
        <button type="button" className={quiet} disabled={busy} onClick={() => void run(() => act.record({ id: p.id, kind: "split", money: 0, units: 1 }))}>It didn&apos;t change</button>
      </div>
    </form>
  );
}

function PlanCard({ p, act }: { p: PlanRow; act: PlanActions }) {
  const [recording, setRecording] = useState<"buy" | "sell" | "fix" | null>(null);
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
  const thin = o && !p.done ? fillNote(o.sell || o.buy, p.turnover, p.currency) : null;
  const nothing = o && o.buy === 0 && o.sell === 0;
  const skip = () => act.record({ id: p.id, kind: "skip", money: 0, units: 0 });
  const name = short(p.symbol);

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
            {p.done.sold > 0 ? `Sold ${fmtMoney(p.done.sold, p.currency)}` : p.done.bought > 0 ? `Bought ${fmtMoney(p.done.bought, p.currency)}` : "Did nothing"}
          </div>
        ) : !o ? (
          <>
            <div className="text-lg font-semibold">Keep the cash</div>
            <p className="text-sm text-muted">{p.split ? "Waiting for you to confirm below." : p.problem}</p>
          </>
        ) : (
          <>
            <div className={`num text-2xl font-semibold ${o.sell > 0 ? "text-sell" : o.buy > 0 ? "text-buy" : ""}`}>
              {o.all ? `Sell all ${fmtNum(o.sellUnits, 6)} ${name}` : o.sell > 0 ? `Sell ${fmtMoney(o.sell, p.currency)}` : o.buy > 0 ? `Buy ${fmtMoney(o.buy, p.currency)}` : "Buy nothing"}
            </div>
            <p className="num text-sm text-muted">
              {nothing ? `Put this week's ${fmtMoney(p.weekly, p.currency)} aside.` : o.all ? `About ${fmtMoney(o.sell, p.currency)}. The trend has broken, and the plan holds only cash until the next buy phase.` : `About ${fmtNum((o.sell || o.buy) / px, p.market === "crypto" ? 6 : 2)} ${short(p.symbol)} at ${fmtPrice(px)}`}
            </p>
            {nothing && p.units > 0 && (
              <p className="text-sm">You still hold {fmtNum(p.units, 6)} {name}. The plan keeps it unless the trend breaks again or it gets expensive.</p>
            )}
          </>
        )}
        {thin && <p className="mt-1 text-sm text-brass">{thin}</p>}
        {p.warning && !p.done && <p className="mt-1 text-sm text-brass">{p.warning}</p>}
        {p.sellNext && <p className="mt-1 text-sm text-sell">The trend has broken since. Unless it recovers, Monday&apos;s order will be to sell everything.</p>}
        {p.unrecorded > 0 && (
          <p className="mt-2 text-xs text-muted">
            {p.unrecorded} {p.unrecorded === 1 ? "week has" : "weeks have"} no record. Their saving is counted in your cash.{" "}
            <button className={textLink} onClick={() => setRecording("fix")}>Correct my balances</button>
          </p>
        )}
      </div>

      {p.split && <Split p={p} act={act} />}
      {recording ? (
        <Record key={recording} p={p} kind={recording} act={act} onDone={() => setRecording(null)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!p.done && o && !nothing && <button className={primary} onClick={() => setRecording(o.sell > 0 ? "sell" : "buy")}>I did this</button>}
          {!p.done && (
            <button className={nothing || !o ? primary : quiet} disabled={busy} onClick={() => void run(skip)}>
              {nothing || !o ? "Done" : "Skip"}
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
          <dd className="font-semibold">{fmtNum(worth, 2)} {gain != null && Math.abs(gain) >= 0.05 && <span className={gain > 0 ? "text-buy" : "text-sell"}>{fmtPct(gain, 1, true)}</span>}</dd>
        </div>
        <div><dt className="text-xs text-muted">Cash reserve</dt><dd className="font-semibold">{fmtNum(p.cash, 2)}</dd></div>
      </dl>

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3 text-sm">
          <p className="num text-muted">
            You own {fmtNum(p.units, 6)} {name}. Had you put everything in straight away each week, it would be worth {fmtNum(everyWeek, 2)}, before fees.
          </p>
          {p.market === "nse" && <p className="text-muted">Small bonus issues, such as 1 for 10, can&apos;t be detected from the price. After one, use &ldquo;Correct my balances&rdquo;.</p>}
          {p.entries.length > 0 && (
            <table className="num w-full text-xs">
              <thead>
                <tr className="text-right text-muted">
                  <th className="py-1 text-left font-medium">Date</th>
                  <th className="py-1 text-left font-medium">What</th>
                  <th className="py-1 font-medium">{p.currency}</th>
                  <th className="py-1 font-medium">{name}</th>
                </tr>
              </thead>
              <tbody>
                {p.entries.map((e) => (
                  <tr key={e.id} className="border-t border-line/60 text-right">
                    <td className="py-1.5 text-left">{fmtDate(e.at)}</td>
                    <td className="text-left">{KIND[e.kind]}</td>
                    <td>{e.kind === "skip" || e.kind === "split" ? "—" : fmtNum(e.money, 2)}</td>
                    <td>{e.kind === "skip" ? "—" : e.kind === "split" ? `×${fmtNum(e.units, 3)}` : fmtNum(e.units, 6)}</td>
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
            <button className={textLink} onClick={() => setRecording("buy")}>Record another buy</button>
            {p.units > 0 && <button className={textLink} onClick={() => setRecording("sell")}>Record a sale</button>}
            <button className={textLink} onClick={() => setRecording("fix")}>Correct my balances</button>
            {p.records > 0 && <button className={textLink} disabled={busy} onClick={() => void run(() => act.undo(p.id))}>Undo last record</button>}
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
            <p key={c} className="num text-sm text-muted">Worth <b className="font-semibold text-text">{fmtMoney(t.worth, c)}</b> from {fmtNum(t.putIn, 2)} put in</p>
          ))}
        </div>
        {!adding && plans.length > 0 && <button className={quiet} onClick={() => setAdding(true)}>Add a plan</button>}
      </div>
      <div className="space-y-4 px-4 py-4">
        {adding && choices && <AddPlan choices={choices} taken={new Set(plans.map((p) => p.key))} act={act} onDone={() => setAdding(false)} />}
        {!plans.length && !adding && (
          <div className="py-6 text-center">
            <p className="mx-auto max-w-md text-sm text-muted">Say how much you save each week, and get the exact amount to buy or sell. A reminder comes at 8:00 each morning until you record it.</p>
            <button className={`mt-4 ${primary}`} onClick={() => setAdding(true)}>Add a plan</button>
          </div>
        )}
        {plans.length > 0 && (
          <>
            <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">{plans.map((p) => <PlanCard key={p.id} p={p} act={act} />)}</div>
            <p className="text-xs text-faint">Your weekly saving is added every Monday by itself. This only keeps records: nothing is bought or sold for you.</p>
            {plans.some((p) => p.market === "nse") && <PriceCredit />}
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
