"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { MARKET_LABEL, TIMEFRAMES, fmtNum } from "@/lib/format";
import { isHidden, visibleMarket } from "@/lib/markets";
import { useInstall } from "@/lib/pwa";
import { AccessPanel } from "./AccessPanel";
import { AdviserPanel } from "./AdviserPanel";
import { AlertSettings } from "./AlertSettings";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { ChartPanel } from "./ChartPanel";
import { CurrencyPanel } from "./CurrencyPanel";
import { CycleMap } from "./CycleMap";
import { CyclePanel } from "./CyclePanel";
import { InstallGuide } from "./InstallGuide";
import { MobileMenu } from "./MobileMenu";
import { MyPlan } from "./MyPlan";
import { NotificationCenter, type OpenTarget } from "./NotificationCenter";
import { PerformanceCalendar } from "./PerformanceCalendar";
import { ReadinessStrip } from "./ReadinessStrip";
import { SettingsDrawer } from "./SettingsDrawer";
import { SignalBoard } from "./SignalBoard";
import { StockEvidence } from "./StockEvidence";
import { TicketPanel } from "./TicketPanel";
import { useKeepPush } from "./useKeepPush";
import { placeAfterUpdate, savePlace, type Place } from "@/lib/update";
import type { Me } from "./types";

const MARKETS = (["all", "deriv", "us", "nse", "crypto"] as const).filter((m) => !isHidden(m));
type Tab = "signals" | "plan" | "trade" | "calendar" | "markets";

/** A notification tap opens /?market=…&signal=…; read it once, then tidy the URL. */
function initialTarget(): OpenTarget | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  if (q.get("open") === "plan") {
    window.history.replaceState(null, "", window.location.pathname);
    return { market: "all", signalId: null, plan: true };
  }
  if (q.get("open") === "adviser") {
    window.history.replaceState(null, "", window.location.pathname);
    return { market: "all", signalId: null, brief: true };
  }
  const market = q.get("market");
  if (!market || !(MARKETS as readonly string[]).includes(market)) return null;
  window.history.replaceState(null, "", window.location.pathname);
  return { market, signalId: q.get("signal") };
}

/** After an automatic update, back to the same screen. A notification tap still wins. */
function resumePlace(): Place | null {
  if (typeof window === "undefined" || window.location.search) return null;
  const p = placeAfterUpdate();
  return p && (MARKETS as readonly string[]).includes(p.market) ? p : null;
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

/** Phone-sized chip row that scrolls sideways instead of overflowing. */
function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  // Bring the chosen chip into view when the market changes from elsewhere.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>("[aria-checked=true]");
    if (row.current && el) row.current.scrollTo({ left: el.offsetLeft - (row.current.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [value]);
  return (
    <div ref={row} role="radiogroup" aria-label={label} className="no-scrollbar relative -mx-4 flex gap-2 overflow-x-auto px-4">
      {options.map((o) => (
        <button
          key={o.key}
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold whitespace-nowrap ${
            value === o.key ? "border-brass bg-brass-soft text-text" : "border-line text-muted"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const TAB_ICONS: Record<Tab, React.ReactNode> = {
  signals: <path d="M4 6h16M4 12h16M4 18h10" />,
  plan: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  trade: <path d="M6 4v16M6 8h3v6H6M14 6v14M14 9h3v6h-3M3 20h18" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  markets: <path d="M4 19V9M10 19V5M16 19v-7M21 19H3" />,
};
const TAB_LABEL: Record<Tab, string> = { signals: "Signals", plan: "My plan", trade: "Trade", calendar: "Calendar", markets: "Markets" };

export function Terminal({ me }: { me: Me }) {
  const { signOut } = useAuthActions();
  const [resume] = useState(resumePlace);
  const [target] = useState(initialTarget);
  const [market, setMarket] = useState<string>((target && !target.plan ? target.market : null) ?? resume?.market ?? visibleMarket(me.settings.defaultMarket || "all"));
  const [timeframe, setTimeframe] = useState<string>(resume?.timeframe ?? (me.settings.defaultTimeframe || "1m"));
  const [allHorizons, setAllHorizons] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(target?.signalId ?? resume?.signalId ?? null);
  const [instrumentKey, setInstrumentKey] = useState<string | null>(resume?.instrumentKey ?? null);
  const [tab, setTab] = useState<Tab>(target?.plan ? "plan" : target?.signalId ? "trade" : resume && resume.tab in TAB_LABEL ? (resume.tab as Tab) : "signals");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [view, setView] = useState<"desk" | "access" | "adviser" | "currency">(target?.brief ? "adviser" : ((resume?.view as "desk" | undefined) ?? "desk"));
  const install = useInstall();
  useEffect(() => savePlace({ market, timeframe, tab, view, signalId: selectedId, instrumentKey }), [market, timeframe, tab, view, selectedId, instrumentKey]);
  useKeepPush();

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

  // Each phone tab keeps its own place, so going back to a long list doesn't
  // start it again. A newly chosen signal always opens at the top.
  const scroller = useRef<HTMLDivElement>(null);
  const places = useRef<Partial<Record<Tab, number>>>({});
  const goTo = (t: Tab, fresh = false) => {
    if (t === tab && view === "desk") {
      scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (view === "desk") places.current[tab] = scroller.current?.scrollTop ?? 0;
    if (fresh) places.current[t] = 0;
    setView("desk");
    setTab(t);
  };
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: view === "desk" ? (places.current[tab] ?? 0) : 0 });
  }, [tab, view]);

  // iPhones push the whole page up to show a field above the keyboard and
  // don't always put it back.
  useEffect(() => {
    const settle = () => setTimeout(() => {
      const el = document.activeElement;
      if (window.innerWidth < 1024 && !el?.matches("input, select, textarea")) window.scrollTo(0, 0);
    }, 50);
    document.addEventListener("focusout", settle);
    return () => document.removeEventListener("focusout", settle);
  }, []);

  const isAdmin = me.role === "admin" || me.role === "superadmin";
  const isSuper = me.role === "superadmin";
  const s = me.settings;
  const canInstall = !install.installed && (install.canPrompt || install.ios);

  const pickMarket = (m: string) => {
    setMarket(m);
    setSelectedId(null);
    setInstrumentKey(null);
    places.current = {};
  };
  const openTarget = (t: OpenTarget) => {
    if (t.brief) return setView("adviser");
    if (t.plan) return goTo("plan", true);
    setMarket(visibleMarket(t.market));
    setAllHorizons(true);
    setInstrumentKey(null);
    setSelectedId(t.signalId);
    goTo(t.signalId ? "trade" : "signals", true);
  };
  const show = (...tabs: Tab[]) => (tabs.includes(tab) ? "block" : "hidden lg:block");

  const marketOptions = MARKETS.map((m) => ({ key: m, label: m === "all" ? "All" : MARKET_LABEL[m] }));
  const tfOptions = TIMEFRAMES.map((t) => ({ key: t.key, label: t.label, title: t.long }));
  const onTimeframe = (v: string) => {
    setTimeframe(v);
    if (!allHorizons) setSelectedId(null);
  };

  return (
    <div className="desk lg:min-h-screen">
      <header className="z-20 shrink-0 border-b border-line bg-ink pt-[env(safe-area-inset-top)] lg:sticky lg:top-0">
        <div className="mx-auto flex max-w-[1600px] items-center gap-x-4 gap-y-3 px-4 py-2.5 lg:px-6 lg:py-3 xl:flex-wrap xl:gap-x-6">
          <button onClick={() => setView("desk")} className="expanded -my-2 py-2 text-base font-semibold text-brass">
            Trade Desk
          </button>
          {view === "desk" && (
            <div className="hidden items-center gap-4 lg:flex xl:gap-6">
              <Segmented label="Market" value={market} onChange={pickMarket} options={marketOptions} />
              <Segmented label="Timeframe" value={timeframe} onChange={onTimeframe} options={tfOptions} />
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            {canInstall && (
              <button
                onClick={() => setInstallOpen(true)}
                className="hidden rounded-md border border-brass/60 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-brass hover:border-brass xl:block"
              >
                Install app
              </button>
            )}
            <NotificationCenter onOpen={openTarget} onSettings={() => setAlertsOpen(true)} />
            <button
              onClick={() => setSettingsOpen(true)}
              className="num hidden rounded-md border border-line px-3 py-1.5 text-sm whitespace-nowrap hover:border-line-strong xl:block"
              title="Capital and risk used to size every trade"
            >
              <span className="hidden text-muted 2xl:inline">Capital </span>
              USD {fmtNum(s.capitalUsd, 0)} <span className="text-faint">/</span> KES {fmtNum(s.capitalKes, 0)}
              <span className="text-faint"> at </span>
              {fmtNum(s.riskPct, 2)}% risk
            </button>
            {isSuper && (
              <button
                onClick={() => setView(view === "adviser" ? "desk" : "adviser")}
                className={`hidden rounded-md border px-3 py-1.5 text-sm font-semibold whitespace-nowrap lg:block ${
                  view === "adviser" ? "border-brass text-brass" : "border-line hover:border-line-strong"
                }`}
              >
                {view === "adviser" ? "Back to desk" : "Money adviser"}
              </button>
            )}
            {isSuper && (
              <button
                onClick={() => setView(view === "currency" ? "desk" : "currency")}
                className={`hidden rounded-md border px-3 py-1.5 text-sm font-semibold whitespace-nowrap lg:block ${
                  view === "currency" ? "border-brass text-brass" : "border-line hover:border-line-strong"
                }`}
              >
                {view === "currency" ? "Back to desk" : "Currency"}
              </button>
            )}
            {isAdmin && (
              <button
                onClick={() => setView(view === "access" ? "desk" : "access")}
                className={`hidden rounded-md border px-3 py-1.5 text-sm font-semibold xl:block ${
                  view === "access" ? "border-brass text-brass" : "border-line hover:border-line-strong"
                }`}
              >
                {view === "access" ? "Back to desk" : "People"}
              </button>
            )}
            <button
              onClick={() => void signOut()}
              className="hidden rounded-md px-3 py-1.5 text-sm whitespace-nowrap text-muted hover:text-text xl:block"
              title={me.email}
            >
              Sign out
            </button>
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Menu"
              className="grid h-9 w-9 place-items-center rounded-md border border-line text-muted xl:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div ref={scroller} data-scroll className="desk-scroll">
      {view === "access" ? (
        <div>
          <AccessPanel myRole={me.role} myEmail={me.email} />
        </div>
      ) : view === "adviser" && isSuper ? (
        <AdviserPanel />
      ) : view === "currency" && isSuper ? (
        <CurrencyPanel />
      ) : (
        <main className="mx-auto max-w-[1600px] space-y-4 px-4 pt-4 pb-6 lg:space-y-5 lg:px-6 lg:py-5">
          {/* Phone filters: market chips on every tab; timeframe chips on Trade and Signals. */}
          <div className={`space-y-2 lg:hidden ${tab === "plan" ? "hidden" : ""}`}>
            {tab !== "plan" && <Chips label="Market" value={market} onChange={pickMarket} options={marketOptions} />}
            {(tab === "trade" || tab === "signals") && (
              <Chips label="Timeframe" value={timeframe} onChange={onTimeframe} options={tfOptions} />
            )}
          </div>

          <div className={show("signals", "markets")}>
            <ReadinessStrip rows={overview ?? null} market={market} onPick={pickMarket} detail={tab === "markets"} />
          </div>

          <div className={show("signals")}>
            <CycleMap
              market={market}
              timeframe={timeframe}
              onOpen={(key) => {
                setInstrumentKey(key);
                setSelectedId(signals?.find((x) => x.instrumentKey === key)?.id ?? "none");
                goTo("trade", true);
              }}
            />
          </div>

          {(market === "crypto" || market === "all") && (
            <div className={show("signals")}>
              <CyclePanel timeframe={timeframe} />
            </div>
          )}

          <div className={show("plan")}>
            <MyPlan />
          </div>

          <div className={`${show("trade")} lg:grid lg:gap-5 xl:grid-cols-[minmax(0,1fr)_400px]`}>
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
            <div className="mt-4 lg:mt-0">
              <TicketPanel signal={selected} settings={s} onOpenSettings={() => setSettingsOpen(true)} />
            </div>
          </div>

          <div className={show("signals")}>
            <SignalBoard
              signals={signals ?? null}
              selectedId={selected?.id ?? null}
              onSelect={(sig) => {
                setSelectedId(sig.id);
                setInstrumentKey(sig.instrumentKey);
                goTo("trade", true);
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
          </div>

          {(market === "us" || market === "nse") && (
            <div className={show("signals")}>
              <StockEvidence key={market} market={market} />
            </div>
          )}

          <div className={show("calendar")}>
            <PerformanceCalendar market={market} settings={s} />
          </div>

          <div className={show("markets")}>
            <AnalyticsPanel rows={overview ?? null} market={market} />
          </div>

          <footer className={`${show("markets")} pt-2 pb-4 text-xs leading-relaxed text-faint lg:pb-8`}>
            Signals are model output, not financial advice. Markets marked as paper trading have not yet passed
            validation on unseen data. Size every position to a loss you can accept.
          </footer>
        </main>
      )}
      </div>

      {/* Phone and tablet tab bar */}
      <nav
        aria-label="Sections"
        className="z-20 shrink-0 border-t border-line bg-ink pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {(Object.keys(TAB_LABEL) as Tab[]).map((t) => {
            const active = view === "desk" && tab === t;
            return (
              <button
                key={t}
                onClick={() => goTo(t)}
                aria-current={active ? "page" : undefined}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                  active ? "text-brass" : "text-muted"
                }`}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  {TAB_ICONS[t]}
                </svg>
                {TAB_LABEL[t]}
              </button>
            );
          })}
        </div>
      </nav>

      {menuOpen && (
        <MobileMenu
          me={me}
          canInstall={canInstall}
          isAdmin={isAdmin}
          onClose={() => setMenuOpen(false)}
          onCapital={() => setSettingsOpen(true)}
          onAlerts={() => setAlertsOpen(true)}
          onInstall={() => setInstallOpen(true)}
          onPeople={() => setView("access")}
          onAdviser={isSuper ? () => setView("adviser") : undefined}
          onCurrency={isSuper ? () => setView("currency") : undefined}
          onSignOut={() => void signOut()}
        />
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
