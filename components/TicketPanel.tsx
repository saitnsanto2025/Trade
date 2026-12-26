"use client";

import { useEffect, useState } from "react";
import { MARKET_LABEL, confidenceGrade, fmtDate, fmtMoney, fmtNum, fmtPct, fmtPrice, relTime } from "@/lib/format";
import { sizePosition, type TraderSettings } from "@/lib/sizing";
import { fillNote } from "@/lib/cycle/liquidity";
import { STRATEGY } from "@/lib/cycle/signal";
import type { Signal } from "./types";

export function sideStyle(side: Signal["side"]) {
  if (side === "buy") return { solid: "bg-buy text-ink", text: "text-buy", soft: "bg-buy-soft" };
  if (side === "sell") return { solid: "bg-sell text-white", text: "text-sell", soft: "bg-sell-soft" };
  return { solid: "bg-line-strong text-text", text: "text-muted", soft: "bg-raised" };
}

export function actionLabel(s: Pick<Signal, "action" | "side">) {
  switch (s.action) {
    case "BUY":
      return "Buy";
    case "SELL":
      return "Sell";
    case "EXIT":
      return "Sell to exit";
    case "HOLD":
      return "Hold";
    case "AVOID":
      return "Avoid";
    case "WAIT":
      return "Wait";
    default:
      return s.action;
  }
}

/**
 * The trade drawn to scale: where the stop, entry, targets and today's price
 * sit relative to each other. Reward is tinted in the trade's colour, risk is
 * hatched.
 */
function Ladder({ s }: { s: Signal }) {
  const pts = [s.entry, s.stop, s.target1, s.target2, s.lastPrice].filter((x): x is number => x != null);
  const hi = Math.max(...pts);
  const lo = Math.min(...pts);
  const pad = (hi - lo) * 0.08 || s.entry * 0.01;
  const top = hi + pad;
  const bot = lo - pad;
  const y = (p: number) => ((top - p) / (top - bot)) * 100;
  const st = sideStyle(s.side);
  const farTarget = s.target2 ?? s.target1;

  const marks: { p: number; label: string; cls: string }[] = [];
  if (s.target2 != null) marks.push({ p: s.target2, label: "TP2", cls: st.text });
  if (s.target1 != null) marks.push({ p: s.target1, label: "TP1", cls: st.text });
  marks.push({ p: s.entry, label: "Entry", cls: "text-text" });
  if (s.stop != null) marks.push({ p: s.stop, label: "Stop", cls: "text-muted" });

  // Lines sit at the true price; labels are nudged apart so none overlap.
  const GAP = 9;
  const labels = marks.map((m) => ({ ...m, at: y(m.p) })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < labels.length; i++) labels[i].at = Math.max(labels[i].at, labels[i - 1].at + GAP);
  const over = labels[labels.length - 1].at - 97;
  if (over > 0) {
    labels[labels.length - 1].at -= over;
    for (let i = labels.length - 2; i >= 0; i--) labels[i].at = Math.min(labels[i].at, labels[i + 1].at - GAP);
  }

  return (
    <div className="relative h-56 w-full" aria-hidden="true">
      <div className="absolute inset-y-0 left-0 w-10 rounded-sm bg-raised" />
      {farTarget != null && (
        <div
          className={`absolute left-0 w-10 ${s.side === "sell" ? "bg-sell/35" : "bg-buy/35"}`}
          style={{ top: `${Math.min(y(farTarget), y(s.entry))}%`, height: `${Math.abs(y(farTarget) - y(s.entry))}%` }}
        />
      )}
      {s.stop != null && (
        <div
          className="hatch absolute left-0 w-10"
          style={{ top: `${Math.min(y(s.stop), y(s.entry))}%`, height: `${Math.abs(y(s.stop) - y(s.entry))}%` }}
        />
      )}
      {marks.map((m) => (
        <div key={m.label} className={`absolute left-0 w-12 ${m.label === "Entry" ? "h-0.5 bg-text" : "h-px bg-line-strong"}`} style={{ top: `${y(m.p)}%` }} />
      ))}
      {labels.map((m) => (
        <div key={m.label} className={`num absolute left-14 -translate-y-1/2 text-xs whitespace-nowrap ${m.cls}`} style={{ top: `${m.at}%` }}>
          <span className="font-semibold">{m.label}</span>
        </div>
      ))}
      {s.lastPrice != null && (
        <div className="absolute left-10 flex items-center" style={{ top: `${y(s.lastPrice)}%` }}>
          <div className="-ml-1 h-0 w-0 -translate-y-1/2 border-y-[5px] border-r-[7px] border-y-transparent border-r-brass" />
        </div>
      )}
    </div>
  );
}

function Row({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-sm whitespace-nowrap text-muted">{label}</span>
      <span className={`num text-right font-semibold ${tone ?? ""}`}>
        {value}
        {sub && <span className="ml-1 text-xs font-normal text-muted">{sub}</span>}
      </span>
    </div>
  );
}

/** Current time, refreshed every 30 seconds so relative times stay accurate. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function TicketPanel({
  signal: s,
  settings,
  onOpenSettings,
}: {
  signal: Signal | null;
  settings: TraderSettings;
  onOpenSettings: () => void;
}) {
  const now = useNow();
  if (!s) {
    return (
      <aside className="grid min-h-[180px] place-items-center rounded-lg border border-line bg-panel px-8 py-8 text-center lg:min-h-[520px]">
        <div>
          <h2 className="font-semibold">No trade selected</h2>
          <p className="mt-2 text-sm text-muted">Pick a signal from the board to see its entry, stop, targets and your position size.</p>
        </div>
      </aside>
    );
  }
  const st = sideStyle(s.side);
  const size = sizePosition(s, settings);
  const thin = size.ok ? fillNote(size.notional, s.turnover, size.currency) : null;
  const grade = confidenceGrade(s.confidence);
  const reasons = s.analytics.reasons ?? [];
  const a = s.analytics;
  const dca = s.strategy === STRATEGY;
  // Only the buy and profit-taking phases have a price level worth a bar.
  const level = s.scoreFailed ? null : !dca ? "Model confidence" : !a.phase ? null : s.action === "BUY" ? "How cheap it is" : s.side === "sell" && s.confidence !== 50 ? "How expensive it is" : null;

  return (
    <aside className="rounded-lg border border-line bg-panel" aria-label={`Trade ticket for ${s.symbol}`}>
      <div className="flex items-start gap-3 border-b border-line px-4 py-4">
        <span className={`expanded rounded px-3 py-1.5 text-base font-bold ${st.solid}`}>{actionLabel(s)}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-semibold">{s.symbol}</div>
          <div className="line-clamp-2 text-sm text-muted lg:truncate">
            {MARKET_LABEL[s.market]}, {s.strategy}
          </div>
        </div>
        <span
          className={`shrink-0 rounded border px-2 py-1 text-xs font-semibold ${
            s.validated ? "border-buy/50 text-buy" : "border-brass/50 text-brass"
          }`}
          title={s.validated ? "This market passed validation" : "This market has not passed validation yet"}
        >
          {dca ? "Paper" : s.validated ? "Validated" : `Paper, test ${fmtNum(s.readinessPercent, 0)}% done`}
        </span>
      </div>

      {s.scoreFailed && <p className="border-b border-line px-4 py-3 text-sm text-muted">{s.confidenceNote}</p>}
      <div className={level ? "border-b border-line px-4 py-4" : "hidden"}>
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-muted">{level}</span>
          <span className="num">
            <span className="expanded text-2xl font-semibold">{fmtNum(s.confidence, 0)}</span>
            <span className="text-muted"> / 100{dca ? "" : `, ${grade.toLowerCase()}`}</span>
          </span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-line">
          <div className={`h-full rounded-full ${s.side === "sell" ? "bg-sell" : "bg-buy"}`} style={{ width: `${s.confidence}%` }} />
        </div>
        {s.confidenceNote && <p className="mt-2 text-xs text-faint">{s.confidenceNote}</p>}
      </div>

      <div className={dca ? "hidden" : "grid grid-cols-[1fr_1fr] gap-4 border-b border-line px-4 py-4"}>
        <Ladder s={s} />
        <div className="text-sm">
          <Row label="Entry" value={fmtPrice(s.entry)} />
          <Row label="Stop loss" value={fmtPrice(s.stop)} sub={size.ok ? `−${fmtPct(size.stopDistancePct, 2)}` : undefined} />
          <Row label="Take profit 1" value={fmtPrice(s.target1)} tone={st.text} />
          {s.target2 != null && <Row label="Take profit 2" value={fmtPrice(s.target2)} tone={st.text} />}
          <Row label="Now" value={fmtPrice(s.lastPrice)} tone="text-brass" />
          {size.ok && size.rr1 != null && <Row label="Reward : risk" value={`${size.rr1.toFixed(2)} : 1`} />}
        </div>
      </div>

      <div className="border-b border-line px-4 py-4">
        <h3 className="text-sm font-semibold">When to trade</h3>
        <div className="mt-1 text-sm">
          <Row label={dca ? "Phase began" : "Signal issued"} value={fmtDate(s.validFrom, !dca)} sub={relTime(s.validFrom, now)} />
          <Row label="Hold for" value={s.holdLabel} />
          {dca ? (
            <Row label="Price at last close" value={fmtPrice(s.entry)} />
          ) : (
            <Row label="Exit by" value={fmtDate(s.validUntil, s.market === "deriv")} sub={relTime(s.validUntil, now)} />
          )}
        </div>
      </div>

      <div className="border-b border-line px-4 py-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">{dca ? "What to do each week" : "Your position"}</h3>
          <button onClick={onOpenSettings} className={dca ? "hidden" : "text-xs text-muted underline decoration-line-strong underline-offset-4 hover:text-text py-1"}>
            Change capital
          </button>
        </div>
        {dca ? (
          <p className={`mt-2 text-base font-semibold ${st.text}`}>{a.plan ? `${a.plan}.` : "Nothing until there is a signal."}</p>
        ) : size.ok ? (
          <div className="mt-2">
            <div className="text-sm text-muted">Amount to enter with</div>
            <div className={`num expanded text-3xl font-semibold ${st.text}`}>{fmtMoney(size.stake ?? size.notional, size.currency)}</div>
            <div className="num text-sm text-muted">
              {size.stake != null
                ? `Stake at x${fmtNum(settings.derivMultiplier, 0)} multiplier, ${fmtMoney(size.notional, size.currency)} exposure`
                : `${fmtNum(size.units, size.unitLabel === "shares" ? 0 : 6)} ${size.unitLabel} at ${fmtPrice(s.entry)}`}
            </div>
            <div className="mt-3 text-sm">
              <Row label="Loss if stopped" value={fmtMoney(size.riskAmount, size.currency)} sub={fmtPct(size.riskPctOfCapital, 2)} tone="text-sell" />
              <Row label="Profit at TP1" value={fmtMoney(size.reward1, size.currency)} tone="text-buy" />
              {size.reward2 != null && <Row label="Profit at TP2" value={fmtMoney(size.reward2, size.currency)} tone="text-buy" />}
            </div>
            {thin && <p className="mt-2 text-sm text-brass">{thin}</p>}
            {size.capped && (
              <p className="mt-2 text-xs text-faint">
                Capped at your {fmtNum(settings.maxPositionPct, 0)}% maximum position, so you risk less than your full {fmtNum(settings.riskPct, 2)}%.
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">{size.reason}</p>
        )}
      </div>

      <div className="px-4 py-4">
        <h3 className="text-sm font-semibold">Why this trade</h3>
        {reasons.length ? (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">The model gave no written reasons for this signal.</p>
        )}
        <div className="mt-3 grid gap-x-6 text-sm sm:grid-cols-2 xl:grid-cols-1">
          {a.rank != null && <Row label="Model rank" value={a.rankOf ? `${a.rank} of ${a.rankOf}` : String(a.rank)} />}
          {a.expectedUpsidePct != null && <Row label="Expected upside" value={fmtPct(a.expectedUpsidePct, 1, true)} tone="text-buy" />}
          {a.expectedDrawdownPct != null && <Row label="Expected dip" value={fmtPct(-Math.abs(a.expectedDrawdownPct), 1)} tone="text-sell" />}
          {a.rsi != null && <Row label="RSI at signal" value={a.rsi.toFixed(0)} />}
          {a.atrPct != null && <Row label="ATR at signal" value={fmtPct(a.atrPct, 2)} />}
          {a.regime && <Row label="Regime" value={a.regime} />}
          {a.trend && <Row label="Trend" value={a.trend} />}
        </div>
        {!s.validated && (
          <p className="mt-4 rounded-md border border-brass/30 bg-brass-soft px-3 py-2 text-xs leading-relaxed">
            {dca
              ? "Paper trade. This plan is still being followed on paper, so treat it as practice."
              : `Paper trade. ${MARKET_LABEL[s.market]} has not yet passed validation on unseen data, so treat this as practice until its progress bar reaches 100% and it shows as validated.`}
          </p>
        )}
      </div>
    </aside>
  );
}
