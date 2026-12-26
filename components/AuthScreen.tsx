"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useState } from "react";
import { isHidden } from "@/lib/markets";

const DESKS = [
  { key: "deriv", name: "Deriv", detail: "Intraday scalps on synthetic indices and crypto CFDs" },
  { name: "US stocks", detail: "Weekly buying by market cycle, plus five-session swings" },
  { name: "NSE Kenya", detail: "Weekly buying by market cycle across every listed company" },
  { name: "Crypto", detail: "Weekly buying by market cycle for Bitcoin, Ethereum, Solana and Aave" },
].filter((d) => !d.key || !isHidden(d.key));

export function AuthScreen() {
  const { signIn } = useAuthActions();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const form = new FormData(e.currentTarget);
    form.set("flow", mode);
    try {
      await signIn("password", form);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/InvalidSecret|InvalidAccountId|Invalid credentials/i.test(msg)) {
        setError("That email and password don't match an account.");
      } else if (/already exists/i.test(msg)) {
        setError("An account with this email already exists. Sign in instead.");
      } else {
        setError(msg.replace(/^.*Uncaught Error: /, "").split("\n")[0] || "Sign-in failed. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:grid lg:grid-cols-[1.1fr_1fr]">
      <section className="order-2 flex flex-col justify-between border-line px-6 py-10 sm:px-8 lg:order-none lg:border-r lg:px-14 lg:py-14">
        <div className="expanded hidden text-sm font-semibold tracking-wide text-brass lg:block">Trade Desk</div>
        <div className="mb-10 max-w-xl lg:my-14">
          <h1 className="expanded text-2xl sm:text-4xl leading-[1.1] font-semibold text-balance lg:text-5xl">
            Every market you trade, with the entry, the stop and the size already worked out.
          </h1>
          <p className="mt-6 max-w-md text-base text-muted">
            Signals come straight from the models. Until a market proves itself on unseen data, its signals are marked
            as paper trades and you can see how close it is to passing.
          </p>
        </div>
        <ul className={`grid gap-px overflow-hidden rounded-md border border-line bg-line ${DESKS.length % 2 ? "" : "sm:grid-cols-2"}`}>
          {DESKS.map((d) => (
            <li key={d.name} className="bg-ink px-4 py-3">
              <div className="font-semibold">{d.name}</div>
              <div className="text-sm text-muted">{d.detail}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col justify-center border-b border-line px-6 py-10 sm:px-8 lg:border-b-0 lg:px-16">
        {/* Phones: signing in comes first, the introduction below it. */}
        <div className="expanded mb-8 text-lg font-semibold text-brass lg:hidden">Trade Desk</div>
        <form onSubmit={onSubmit} className="w-full max-w-sm" aria-describedby={error ? "auth-error" : undefined}>
          <h2 className="text-2xl font-semibold">{mode === "signIn" ? "Sign in" : "Request access"}</h2>
          <p className="mt-2 text-sm text-muted">
            {mode === "signIn"
              ? "Use the email and password you registered with."
              : "Create an account. An admin approves new traders before they can see signals."}
          </p>

          <div className="mt-8 space-y-4">
            {mode === "signUp" && (
              <label className="block">
                <span className="text-sm text-muted">Full name</span>
                <input name="name" autoComplete="name" required className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2.5 outline-none focus:border-brass" />
              </label>
            )}
            <label className="block">
              <span className="text-sm text-muted">Email</span>
              <input name="email" type="email" autoComplete="email" required className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2.5 outline-none focus:border-brass" />
            </label>
            <label className="block">
              <span className="text-sm text-muted">Password</span>
              <input
                name="password"
                type="password"
                autoComplete={mode === "signIn" ? "current-password" : "new-password"}
                minLength={mode === "signUp" ? 10 : undefined}
                required
                className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2.5 outline-none focus:border-brass"
              />
              {mode === "signUp" && <span className="mt-1 block text-xs text-faint">At least 10 characters.</span>}
            </label>
          </div>

          {error && (
            <p id="auth-error" role="alert" className="mt-4 rounded-md border border-sell/40 bg-sell-soft px-3 py-2 text-sm">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-6 w-full rounded-md bg-brass px-4 py-2.5 font-semibold text-ink transition-opacity disabled:opacity-60"
          >
            {busy ? "Please wait…" : mode === "signIn" ? "Sign in" : "Create account"}
          </button>

          <p className="mt-6 text-sm text-muted">
            {mode === "signIn" ? "New here? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signIn" ? "signUp" : "signIn");
                setError(null);
              }}
              className="font-semibold text-text underline decoration-line-strong underline-offset-4 hover:decoration-brass"
            >
              {mode === "signIn" ? "Request access" : "Sign in"}
            </button>
          </p>
        </form>
      </section>
    </main>
  );
}
