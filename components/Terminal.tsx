"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, TIMEFRAMES, fmtNum } from "@/lib/format";
import { useInstall } from "@/lib/pwa";
import { AccessPanel } from "./AccessPanel";
import { AlertSettings } from "./AlertSettings";
import { InstallGuide } from "./InstallGuide";
import { NotificationCenter, type OpenTarget } from "./NotificationCenter";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { ChartPanel } from "./ChartPanel";
import { PerformanceCalendar } from "./PerformanceCalendar";
import { ReadinessStrip } from "./ReadinessStrip";
import { SettingsDrawer } from "./SettingsDrawer";
import { SignalBoard } from "./SignalBoard";
import { TicketPanel } from "./TicketPanel";
import type { Me } from "./types";

const MARKETS = ["all", "deriv", "us", "nse", "crypto"] as const;

/** A notification tap opens /?market=…&signal=…; read it once, then tidy the URL. */
function initialTarget(): OpenTarget | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  const market = q.get("market");
  if (!market || !(MARKETS as readonly string[]).includes(market)) return null;
  window.history.replaceState(null, "", window.location.pathname);
  return { market, signalId: q.get("signal") };
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string; title?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md border border-line bg-panel p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          role="radio"
          aria-checked={value === o.key}
          title={o.title}
          onClick={() => onChange(o.key)}
          className={`rounded px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
            value === o.key ? "bg-raised text-text shadow-[inset_0_-2px_0_var(--color-brass)]" : "text-muted hover:text-text"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Terminal({ me }: { me: Me }) {
  const { signOut } = useAuthActions();
  const [target] = useState(initialTarget);
  const [market, setMarket] = useState<string>(target?.market ?? (me.settings.defaultMarket || "all"));
  const [timeframe, setTimeframe] = useState<string>(me.settings.defaultTimeframe || "1m");
  const [allHorizons, setAllHorizons] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(target?.signalId ?? null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const install = useInstall();
  const [instrumentKey, setInstrumentKey] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [view, setView] = useState<"desk" | "access">("desk");

  const overview = useQuery(api.markets.overview, {});
  const signals = useQuery(api.signals.board, { market, horizon: allHorizons ? "all" : timeframe });
  const instruments = useQuery(api.candles.instruments, { market });

  // The selection follows the filters: an explicit pick if it's still on the
  // board, otherwise the strongest signal, otherwise the first instrument.
  const selected = useMemo(() => {
    if (!signals || selectedId === "none") return null;
    return signals.find((x) => x.id === selectedId) ?? signals[0] ?? null;
  }, [signals, selectedId]);
  const activeInstrument =
    (instrumentKey && instruments?.some((i) => i.key === instrumentKey) ? instrumentKey : null) ??
    selected?.instrumentKey ??
    instruments?.[0]?.key ??
    null;

  const isAdmin = me.role === "admin" || me.role === "superadmin";

  const openTarget = (t: OpenTarget) => {
    setView("desk");
    setMarket(t.market);
    setAllHorizons(true);
    setInstrumentKey(null);
    setSelectedId(t.signalId);
  };
  const s = me.settings;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-ink/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 lg:px-6">
          <button onClick={() => setView("desk")} className="expanded text-base font-semibold text-brass">
            Trade Desk
          </button>
          {view === "desk" && (
            <>
              <Segmented
                label="Market"
                value={market}
                onChange={(v) => {
                  setMarket(v);
                  setSelectedId(null);
                  setInstrumentKey(null);
                }}
                options={MARKETS.map((m) => ({ key: m, label: m === "all" ? "All" : MARKET_LABEL[m] }))}
              />
              <Segmented
                label="Timeframe"
                value={timeframe}
                onChange={(v) => {
                  setTimeframe(v);
                  if (!allHorizons) setSelectedId(null);
                }}
                options={TIMEFRAMES.map((t) => ({ key: t.key, label: t.label, title: t.long }))}
              />
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!install.installed && (install.canPrompt || install.ios) && (
              <button
                onClick={() => setInstallOpen(true)}
                className="rounded-md border border-brass/60 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-brass hover:border-brass"
              >
                Install app
              </button>
            )}
            <NotificationCenter onOpen={openTarget} onSettings={() => setAlertsOpen(true)} />
            <button
              onClick={() => setSettingsOpen(true)}
              className="num rounded-md border border-line px-3 py-1.5 text-sm hover:border-line-strong"
              title="Capital and risk used to size every trade"
            >
              <span className="text-muted">Capital </span>
              USD {fmtNum(s.capitalUsd, 0)} <span className="text-faint">/</span> KES {fmtNum(s.capitalKes, 0)}
              <span className="text-faint"> at </span>
              {fmtNum(s.riskPct, 2)}% risk
            </button>
            {isAdmin && (
              <button
                onClick={() => setView(view === "access" ? "desk" : "access")}
                className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${
                  view === "access" ? "border-brass text-brass" : "border-line hover:border-line-strong"
                }`}
              >
                {view === "access" ? "Back to desk" : "People"}
              </button>
            )}
            <button
              onClick={() => void signOut()}
              className="rounded-md px-3 py-1.5 text-sm whitespace-nowrap text-muted hover:text-text"
              title={me.email}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {view === "access" ? (
        <AccessPanel myRole={me.role} myEmail={me.email} />
      ) : (
        <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 lg:px-6">
          <ReadinessStrip rows={overview ?? null} market={market} onPick={(m) => {
              setMarket(m);
              setSelectedId(null);
              setInstrumentKey(null);
            }} />

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
            <ChartPanel
              instrumentKey={activeInstrument}
              instruments={instruments ?? []}
              onInstrument={(k) => {
                setInstrumentKey(k);
                const match = signals?.find((x) => x.instrumentKey === k);
                setSelectedId(match?.id ?? "none");
              }}
              timeframe={timeframe}
              signal={selected && selected.instrumentKey === activeInstrument ? selected : null}
            />
            <TicketPanel signal={selected} settings={s} onOpenSettings={() => setSettingsOpen(true)} />
          </div>

          <SignalBoard
            signals={signals ?? null}
            selectedId={selected?.id ?? null}
            onSelect={(sig) => {
              setSelectedId(sig.id);
              setInstrumentKey(sig.instrumentKey);
            }}
            settings={s}
            timeframe={timeframe}
            allHorizons={allHorizons}
            onToggleHorizons={() => {
              setAllHorizons(!allHorizons);
              setSelectedId(null);
            }}
            marketLabel={MARKET_LABEL[market]}
          />

          <PerformanceCalendar market={market} settings={s} />

          <AnalyticsPanel rows={overview ?? null} market={market} />

          <footer className="pb-8 pt-2 text-xs leading-relaxed text-faint">
            Signals are model output, not financial advice. Markets marked as paper trading have not yet passed
            validation on unseen data. Size every position to a loss you can accept.
          </footer>
        </main>
      )}

      {settingsOpen && <SettingsDrawer settings={s} onClose={() => setSettingsOpen(false)} />}
      {alertsOpen && (
        <AlertSettings
          onClose={() => setAlertsOpen(false)}
          onInstall={() => {
            setAlertsOpen(false);
            setInstallOpen(true);
          }}
        />
      )}
      {installOpen && <InstallGuide onClose={() => setInstallOpen(false)} />}
    </div>
  );
}
