"use client";

import { useEffect, useRef } from "react";
import { fmtNum } from "@/lib/format";
import type { Me } from "./types";

/** Bottom sheet with the account actions that don't fit a phone's top bar. */
export function MobileMenu({
  me,
  canInstall,
  isAdmin,
  onClose,
  onCapital,
  onAlerts,
  onInstall,
  onPeople,
  onAdviser,
  onCurrency,
  onSignOut,
}: {
  me: Me;
  canInstall: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onCapital: () => void;
  onAlerts: () => void;
  onInstall: () => void;
  onPeople: () => void;
  onAdviser?: () => void;
  onCurrency?: () => void;
  onSignOut: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const s = me.settings;
  const item = (label: string, detail: string | null, run: () => void, ref?: React.Ref<HTMLButtonElement>) => (
    <button
      ref={ref}
      onClick={() => {
        onClose();
        run();
      }}
      className="flex w-full items-center justify-between gap-3 border-b border-line/60 px-5 py-4 text-left"
    >
      <span>
        <span className="block font-semibold">{label}</span>
        {detail && <span className="num mt-0.5 block text-sm text-muted">{detail}</span>}
      </span>
      <span aria-hidden="true" className="text-faint">
        ›
      </span>
    </button>
  );

  return (
    <div className="overlay z-40 flex items-end bg-ink/70 xl:hidden" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        onClick={(e) => e.stopPropagation()}
        className="mx-auto max-h-full w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-line bg-panel pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line-strong" />
        <div className="px-5 pt-3 pb-2">
          <div className="truncate font-semibold">{me.name ?? me.email}</div>
          {me.name && me.name !== me.email && <div className="truncate text-sm text-muted">{me.email}</div>}
        </div>
        {item(
          "Capital and risk",
          `USD ${fmtNum(s.capitalUsd, 0)}, KES ${fmtNum(s.capitalKes, 0)}, ${fmtNum(s.riskPct, 2)}% per trade`,
          onCapital,
          first,
        )}
        {item("Alerts", "Markets you follow and notifications", onAlerts)}
        {canInstall && item("Install app", "Add Trade Desk to your home screen", onInstall)}
        {onAdviser && item("Money adviser", "Tax, company structure and buying through the company", onAdviser)}
        {onCurrency && item("Currency", "Shillings to any currency, and back", onCurrency)}
        {isAdmin && item("People", "Approve and manage access", onPeople)}
        <button
          onClick={() => {
            onClose();
            onSignOut();
          }}
          className="w-full px-5 py-4 text-left font-semibold text-sell"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
