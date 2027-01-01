"use client";

import { useEffect, useRef, useState } from "react";
import { BUILD, CHECK_HIDDEN_MS, CHECK_MS, decide, lastTry, liveBuild, reloadFor } from "@/lib/update";

/** Reloads onto a new deployment when nobody is in the middle of something; otherwise offers a button. */
export function AutoUpdate() {
  const [ready, setReady] = useState<string | null>(null);
  const edited = useRef(new Set<HTMLInputElement | HTMLTextAreaElement>());

  useEffect(() => {
    if (BUILD === "dev") return;
    let live: string | null = null, asked = 0, busy = false, lastTouch = Date.now();
    const fields = edited.current;
    const typing = () => {
      for (const f of fields) if (!f.isConnected || !f.value) fields.delete(f);
      return fields.size > 0;
    };
    const act = () => {
      const d = decide({ live, mine: BUILD, now: Date.now(), hidden: document.hidden, typing: typing(), lastTouch, tried: lastTry() });
      if (d === "reload" && live && reloadFor(live)) return;
      setReady(d === "none" ? null : live);
    };
    const check = async () => {
      if (busy) return;
      busy = true;
      asked = Date.now();
      live = (await liveBuild()) ?? live;
      busy = false;
      act();
    };
    const tick = setInterval(() => {
      if (Date.now() - asked >= (document.hidden ? CHECK_HIDDEN_MS : CHECK_MS)) void check();
      else if (live && live !== BUILD) act();
    }, 5_000);

    const touch = () => { lastTouch = Date.now(); };
    // Coming back to the app: nothing has been started yet, so update straight away.
    const back = () => {
      if (document.hidden) return;
      if (Date.now() - lastTouch > 30_000) lastTouch = 0;
      void check();
    };
    const input = (e: Event) => {
      const f = e.target;
      if (f instanceof HTMLTextAreaElement || (f instanceof HTMLInputElement && !["checkbox", "radio", "range"].includes(f.type))) fields.add(f);
    };
    const sent = (e: Event) => {
      for (const f of fields) if ((e.target as Node).contains(f)) fields.delete(f);
      touch();
    };
    const touches = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    touches.forEach((t) => window.addEventListener(t, touch, { passive: true }));
    document.addEventListener("input", input);
    document.addEventListener("submit", sent);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    window.addEventListener("online", back);
    void check();
    return () => {
      clearInterval(tick);
      touches.forEach((t) => window.removeEventListener(t, touch));
      document.removeEventListener("input", input);
      document.removeEventListener("submit", sent);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("online", back);
    };
  }, []);

  if (!ready) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg border border-brass bg-raised px-4 py-3 text-sm shadow-lg lg:bottom-5">
      <span>A new version is ready. It loads by itself when you&apos;re finished.</span>
      <button
        onClick={() => { if (!reloadFor(ready)) window.location.reload(); }}
        className="min-h-9 shrink-0 rounded-md border border-brass px-3 font-semibold text-brass"
      >
        Update now
      </button>
    </div>
  );
}
