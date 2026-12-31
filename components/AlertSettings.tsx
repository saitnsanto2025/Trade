"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL } from "@/lib/format";
import { isHidden } from "@/lib/markets";
import { currentSubscription, disablePush, enablePush, pushState, useInstall, type PushState } from "@/lib/pwa";

const MARKETS = ["deriv", "us", "nse", "crypto"] as const;
type M = (typeof MARKETS)[number];

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#c8a24a]" />
    </label>
  );
}

function Message({ msg }: { msg: { ok: boolean; text: string } }) {
  return (
    <p role="status" className={`mt-4 rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-buy/40 bg-buy-soft" : "border-sell/40 bg-sell-soft"}`}>
      {msg.text}
    </p>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: "This browser can't show notifications.",
  "needs-install": "On iPhone and iPad, add Trade Desk to your Home Screen first, then open it from there to turn notifications on.",
  denied: "Notifications are blocked for this site. Allow them in your browser or system settings, then come back.",
  off: "Off on this device.",
  on: "On for this device.",
};

export function AlertSettings({ onClose, onInstall }: { onClose: () => void; onInstall: () => void }) {
  const prefs = useQuery(api.notifications.prefs, {});
  const save = useMutation(api.notifications.savePrefs);
  const subscribe = useMutation(api.notifications.subscribePush);
  const unsubscribe = useMutation(api.notifications.unsubscribePush);
  const sendTest = useAction(api.push.test);
  const [testing, setTesting] = useState(false);
  const install = useInstall();
  const [form, setForm] = useState<{
    markets: M[];
    newSignals: boolean;
    outcomes: boolean;
    validation: boolean;
    minConfidence: number;
  } | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; push?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // Only the five saved fields: savePrefs rejects anything extra (such as
  // pushDevices or vapidPublicKey from the prefs query).
  const current =
    form ??
    (prefs
      ? {
          markets: prefs.markets as M[],
          newSignals: prefs.newSignals,
          outcomes: prefs.outcomes,
          validation: prefs.validation,
          minConfidence: prefs.minConfidence,
        }
      : null);

  useEffect(() => {
    void pushState().then(setPush);
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (patch: Partial<NonNullable<typeof current>>) => current && setForm({ ...current, ...patch });

  async function onSave() {
    if (!current) return;
    setBusy(true);
    setMsg(null);
    try {
      await save({
        markets: current.markets,
        newSignals: current.newSignals,
        outcomes: current.outcomes,
        validation: current.validation,
        minConfidence: current.minConfidence,
      });
      setMsg({ ok: true, text: "Alert settings saved." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.replace(/^[\s\S]*Uncaught Error: /, "").split("\n")[0] : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function onTest() {
    setTesting(true);
    setMsg({ push: true, ok: true, text: "Coming in about 10 seconds. Lock your phone or switch to another app now." });
    try {
      const sub = await currentSubscription();
      if (!sub) {
        setPush(await pushState());
        setMsg({ push: true, ok: false, text: "This device isn't registered. Turn notifications on first." });
        return;
      }
      setMsg({ push: true, ...(await sendTest({ endpoint: sub.endpoint })) });
    } catch {
      setMsg({ push: true, ok: false, text: "The test couldn't be sent. Check your connection and try again." });
    } finally {
      setTesting(false);
    }
  }

  async function togglePush() {
    setMsg(null);
    setBusy(true);
    try {
      if (push === "on") {
        const endpoint = await disablePush();
        if (endpoint) await unsubscribe({ endpoint });
        setMsg({ push: true, ok: true, text: "Notifications turned off on this device." });
      } else {
        if (!prefs?.vapidPublicKey) {
          setMsg({ push: true, ok: false, text: "Notifications aren't set up on the server yet. The admin needs to add the VAPID keys in Convex." });
          return;
        }
        const sub = await enablePush(prefs.vapidPublicKey);
        await subscribe(sub);
        setMsg({ push: true, ok: true, text: "Notifications turned on. You'll get alerts here even when the app is closed." });
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg({
        push: true,
        ok: false,
        text: m === "denied" ? PUSH_TEXT.denied : m === "dismissed" ? "Notifications weren't turned on." : `Couldn't change notifications: ${m}`,
      });
    } finally {
      setPush(await pushState());
      setBusy(false);
    }
  }

  return (
    <div className="overlay z-40 flex justify-end bg-ink/70" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="alerts-title"
        onClick={(e) => e.stopPropagation()}
        className="scrollbar-thin h-full w-full max-w-md overflow-y-auto border-l border-line bg-panel px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6"
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 id="alerts-title" className="text-xl font-semibold">
              Alerts
            </h2>
            <p className="mt-1 text-sm text-muted">Choose the markets you follow and what to be told about.</p>
          </div>
          <button ref={closeBtn} onClick={onClose} aria-label="Close" className="-mt-2 -mr-2 grid h-10 w-10 shrink-0 place-items-center text-muted hover:text-text">
            ✕
          </button>
        </div>

        {!current ? (
          <div className="mt-6 h-64 animate-pulse rounded-md bg-raised" />
        ) : (
          <>
            <fieldset className="mt-6">
              <legend className="text-sm font-semibold">Markets</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {MARKETS.filter((m) => !isHidden(m)).map((m) => {
                  const on = current.markets.includes(m);
                  return (
                    <label
                      key={m}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                        on ? "border-brass bg-brass-soft" : "border-line hover:border-line-strong"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          set({ markets: e.target.checked ? [...current.markets, m] : current.markets.filter((x) => x !== m) })
                        }
                        className="h-4 w-4 accent-[#c8a24a]"
                      />
                      {MARKET_LABEL[m]}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="mt-5 divide-y divide-line/60">
              <Toggle label="New signals" hint="Buy, sell and exit calls as they come, and an update on each market every morning at 8:00." checked={current.newSignals} onChange={(v) => set({ newSignals: v })} />
              <Toggle label="Results" hint="When a signal closes in profit or at a loss." checked={current.outcomes} onChange={(v) => set({ outcomes: v })} />
              <Toggle label="Validation" hint="When a market passes or fails its validation test." checked={current.validation} onChange={(v) => set({ validation: v })} />
            </div>

            <button
              onClick={() => void onSave()}
              disabled={busy}
              className="mt-5 rounded-md bg-brass px-4 py-2 font-semibold text-ink disabled:opacity-60"
            >
              Save alert settings
            </button>
            {msg && !msg.push && <Message msg={msg} />}
          </>
        )}

        <section className="mt-8 border-t border-line pt-6">
          <h3 className="font-semibold">Notifications on this device</h3>
          <p className="mt-1 text-sm text-muted">{push ? PUSH_TEXT[push] : "Checking…"}</p>
          {(push === "off" || push === "on") && (
            <button
              onClick={() => void togglePush()}
              disabled={busy}
              className={`mt-3 rounded-md px-4 py-2 font-semibold disabled:opacity-60 ${
                push === "on" ? "border border-line hover:border-sell" : "bg-buy text-ink"
              }`}
            >
              {push === "on" ? "Turn off notifications" : "Turn on notifications"}
            </button>
          )}
          {push === "on" && (
            <button onClick={() => void onTest()} disabled={testing || busy} className="mt-3 ml-3 rounded-md border border-brass px-4 py-2 font-semibold text-brass disabled:opacity-60">
              {testing ? "Sending…" : "Send a test"}
            </button>
          )}
          {!install.installed && (push === "needs-install" || install.canPrompt || install.ios) && (
            <button onClick={onInstall} className="mt-3 ml-0 block rounded-md border border-brass px-4 py-2 font-semibold text-brass">
              Install Trade Desk
            </button>
          )}
          {prefs && prefs.pushDevices.length > 0 && (
            <p className="mt-3 text-xs text-faint">
              Notifications are on for {prefs.pushDevices.length} device{prefs.pushDevices.length === 1 ? "" : "s"} on your account.
            </p>
          )}
        </section>

        {msg?.push && <Message msg={msg} />}
      </div>
    </div>
  );
}
