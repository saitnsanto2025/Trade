"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MARKET_LABEL, relTime } from "@/lib/format";
import { useNow } from "./TicketPanel";

type Item = NonNullable<FunctionReturnType<typeof api.notifications.inbox>>["items"][number];
export type OpenTarget = { market: string; signalId: string | null; plan?: boolean; brief?: boolean };

const TONE_DOT = { buy: "bg-buy", sell: "bg-sell", neutral: "bg-brass" } as const;

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
      <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    </svg>
  );
}

function Row({ n, now, onOpen }: { n: Item; now: number; onOpen: (n: Item) => void }) {
  return (
    <button
      onClick={() => onOpen(n)}
      className={`flex w-full gap-3 border-b border-line/60 px-4 py-3 text-left hover:bg-raised ${n.read ? "" : "bg-raised/50"}`}
    >
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[n.tone]} ${n.read ? "opacity-40" : ""}`} />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm ${n.read ? "text-muted" : "font-semibold"}`}>{n.title}</span>
        <span className="num mt-0.5 block text-xs whitespace-pre-line text-muted">{n.body}</span>
        <span className="mt-1 block text-xs text-faint">
          {n.brief ? "Money adviser" : MARKET_LABEL[n.market]}, {relTime(n.createdAt, now)}
        </span>
      </span>
    </button>
  );
}

/** Bell with unread count, the list of alerts, and pop-ups for new ones. */
export function NotificationCenter({ onOpen, onSettings }: { onOpen: (t: OpenTarget) => void; onSettings: () => void }) {
  const inbox = useQuery(api.notifications.inbox, {});
  const markRead = useMutation(api.notifications.markRead);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<Item[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const now = useNow();

  // Pop up anything that arrives while the desk is open (not the backlog).
  useEffect(() => {
    if (!inbox) return;
    if (seen.current === null) {
      seen.current = new Set(inbox.items.map((i) => i.id));
      return;
    }
    const fresh = inbox.items.filter((i) => !seen.current!.has(i.id) && !i.read);
    inbox.items.forEach((i) => seen.current!.add(i.id));
    if (!fresh.length) return;
    const show = fresh.slice(0, 3);
    const timer = setTimeout(() => {
      setToasts((t) => [...show, ...t].slice(0, 3));
    }, 0);
    const clear = setTimeout(() => setToasts((t) => t.filter((x) => !show.some((s) => s.id === x.id))), 9000);
    return () => {
      clearTimeout(timer);
      clearTimeout(clear);
    };
  }, [inbox]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const activate = (n: Item) => {
    if (!n.read) void markRead({ id: n.id as Id<"notifications"> });
    setToasts((t) => t.filter((x) => x.id !== n.id));
    setOpen(false);
    onOpen({ market: n.market, signalId: n.signalId, plan: n.plan, brief: n.brief });
  };

  const unread = inbox?.unread ?? 0;

  return (
    <>
      <div className="lg:relative" ref={panel}>
        <button
          onClick={() => setOpen(!open)}
          aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"}
          aria-expanded={open}
          className="relative grid h-9 w-9 place-items-center rounded-md border border-line text-muted hover:border-line-strong hover:text-text"
        >
          <BellIcon />
          {unread > 0 && (
            <span className="num absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-sell px-1 text-center text-[11px] leading-5 font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
        {open && (
          <div className="absolute inset-x-2 top-[calc(env(safe-area-inset-top)+3.75rem)] z-30 overflow-hidden rounded-lg border border-line bg-panel shadow-[0_12px_40px_rgb(0_0_0/0.45)] lg:inset-x-auto lg:top-auto lg:right-0 lg:mt-2 lg:w-[380px]">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="font-semibold">Alerts</span>
              <div className="flex gap-4 text-sm lg:text-xs">
                {unread > 0 && (
                  <button onClick={() => void markRead({})} className="py-1 text-muted hover:text-text">
                    Mark all read
                  </button>
                )}
                <button
                  onClick={() => {
                    setOpen(false);
                    onSettings();
                  }}
                  className="py-1 font-semibold text-brass hover:underline"
                >
                  Alert settings
                </button>
              </div>
            </div>
            <div className="scrollbar-thin max-h-[65dvh] overflow-y-auto overscroll-contain lg:max-h-[60vh]">
              {!inbox || inbox.items.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted">
                  No alerts yet. New signals and results for the markets you follow appear here.
                </p>
              ) : (
                inbox.items.map((n) => <Row key={n.id} n={n} now={now} onOpen={activate} />)
              )}
            </div>
          </div>
        )}
      </div>

      <div
        className="pointer-events-none absolute right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex w-[min(94vw,360px)] flex-col gap-2 lg:fixed lg:right-4 lg:bottom-4"
        aria-live="polite"
      >
        {toasts.map((n) => (
          <div
            key={n.id}
            className={`pointer-events-auto flex gap-3 rounded-lg border bg-panel p-3 shadow-[0_12px_40px_rgb(0_0_0/0.5)] ${
              n.tone === "sell" ? "border-sell/60" : n.tone === "buy" ? "border-buy/60" : "border-brass/60"
            }`}
          >
            <button onClick={() => activate(n)} className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-semibold">{n.title}</span>
              <span className="num mt-0.5 block text-xs whitespace-pre-line text-muted">{n.body}</span>
            </button>
            <button
              onClick={() => setToasts((t) => t.filter((x) => x.id !== n.id))}
              aria-label="Dismiss"
              className="-m-2 grid h-9 w-9 shrink-0 place-items-center self-start text-faint hover:text-text"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
