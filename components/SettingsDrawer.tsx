"use client";

import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, TIMEFRAMES } from "@/lib/format";
import type { TraderSettings } from "@/lib/sizing";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

const inputCls = "num w-full rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass";

export function SettingsDrawer({ settings, onClose }: { settings: TraderSettings; onClose: () => void }) {
  const save = useMutation(api.users.saveSettings);
  const [form, setForm] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const num = (k: keyof TraderSettings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value === "" ? 0 : Number(e.target.value) });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save(form);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^.*Uncaught Error: /, "").split("\n")[0] : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/70" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
        className="scrollbar-thin h-full w-full max-w-md overflow-y-auto border-l border-line bg-panel px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6"
      >
        <h2 id="settings-title" className="text-xl font-semibold">
          Capital and risk
        </h2>
        <p className="mt-1 text-sm text-muted">Every position size on the desk is worked out from these numbers.</p>

        <div className="mt-6 space-y-5">
          <Field label="Trading capital in USD" hint="Used for Deriv, US stocks and crypto (USDT).">
            <input ref={first} type="number" min={0} step="any" value={form.capitalUsd} onChange={num("capitalUsd")} className={inputCls} />
          </Field>
          <Field label="Trading capital in KES" hint="Used for NSE Kenya.">
            <input type="number" min={0} step="any" value={form.capitalKes} onChange={num("capitalKes")} className={inputCls} />
          </Field>
          <Field label="Risk per trade, % of capital" hint="The most you lose if the stop is hit. Professionals usually keep this at 0.5–2%.">
            <input type="number" min={0.1} max={10} step={0.1} value={form.riskPct} onChange={num("riskPct")} className={inputCls} />
          </Field>
          <Field label="Largest position, % of capital" hint="Caps any single trade, even when the stop is very tight.">
            <input type="number" min={1} max={100} step={1} value={form.maxPositionPct} onChange={num("maxPositionPct")} className={inputCls} />
          </Field>
          <Field label="Deriv multiplier" hint="Set the multiplier you trade with to see your stake instead of full exposure. Leave at 1 if you don't use multipliers.">
            <input type="number" min={1} max={2000} step={1} value={form.derivMultiplier} onChange={num("derivMultiplier")} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Open on market">
              <select value={form.defaultMarket} onChange={(e) => setForm({ ...form, defaultMarket: e.target.value })} className={inputCls}>
                {["all", "deriv", "us", "nse", "crypto"].map((m) => (
                  <option key={m} value={m}>
                    {MARKET_LABEL[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Open on timeframe">
              <select value={form.defaultTimeframe} onChange={(e) => setForm({ ...form, defaultTimeframe: e.target.value })} className={inputCls}>
                {TIMEFRAMES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.long}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-5 rounded-md border border-sell/40 bg-sell-soft px-3 py-2 text-sm">
            {error}
          </p>
        )}

        <div className="mt-8 flex gap-3">
          <button type="submit" disabled={busy} className="rounded-md bg-brass px-4 py-2 font-semibold text-ink disabled:opacity-60">
            {busy ? "Saving…" : "Save settings"}
          </button>
          <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 font-semibold hover:border-line-strong">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
