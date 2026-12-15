"use client";

import { useEffect, useRef } from "react";
import { useInstall } from "@/lib/pwa";

function ShareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="inline align-[-3px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

/** Explains how to install the app on this device, or triggers the browser's prompt. */
export function InstallGuide({ onClose }: { onClose: () => void }) {
  const install = useInstall();
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    btn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/75 px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-line bg-panel p-6"
      >
        <h2 id="install-title" className="text-xl font-semibold">
          Install Trade Desk
        </h2>
        {install.installed ? (
          <p className="mt-3 text-sm text-muted">It&apos;s already installed. You&apos;re using the app now.</p>
        ) : install.canPrompt ? (
          <>
            <p className="mt-3 text-sm text-muted">
              Adds Trade Desk to your home screen or dock, opens it in its own window, and lets it show notifications.
            </p>
            <button
              ref={btn}
              onClick={async () => {
                if (await install.prompt()) onClose();
              }}
              className="mt-5 rounded-md bg-brass px-4 py-2 font-semibold text-ink"
            >
              Install
            </button>
          </>
        ) : install.ios ? (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
            <li>Open this page in Safari.</li>
            <li>
              Tap the Share button <ShareIcon />.
            </li>
            <li>Choose Add to Home Screen, then Add.</li>
            <li>Open Trade Desk from your Home Screen, then turn on notifications under Alerts.</li>
          </ol>
        ) : (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
            <li>In Chrome or Edge, open the browser menu (⋮).</li>
            <li>Choose Install Trade Desk, or Add to Home screen on Android.</li>
            <li>Open the installed app, then turn on notifications under Alerts.</li>
          </ol>
        )}
        <button ref={install.canPrompt ? undefined : btn} onClick={onClose} className="mt-6 block text-sm text-muted hover:text-text">
          Close
        </button>
      </div>
    </div>
  );
}
