"use client";

/** Shown instead of a blank page if a screen fails. */
export default function ErrorScreen({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">Something went wrong on this screen</h1>
        <p className="mt-2 text-muted">Your plans and records are safe. Try again, or reload if it keeps happening.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button onClick={reset} className="h-10 rounded-md bg-brass px-4 font-semibold text-ink">Try again</button>
          <button onClick={() => window.location.reload()} className="h-10 rounded-md border border-line px-4 font-semibold">Reload</button>
        </div>
      </div>
    </main>
  );
}
