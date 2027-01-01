/*
 * Keeps every open copy of the app, in a browser or installed, on the newest
 * deployment. Each build carries its own number (next.config.ts). Open pages
 * ask /version which one is live and reload when it isn't theirs.
 */
export const BUILD = process.env.NEXT_PUBLIC_BUILD ?? "dev";

export const CHECK_MS = 60_000;
export const CHECK_HIDDEN_MS = 5 * 60_000;
/** No touch, key or scroll for this long counts as not in the middle of something. */
export const IDLE_MS = 45_000;
/** If a reload still brings the old version, wait this long before trying for it again. */
export const RETRY_MS = 10 * 60_000;

export type Moment = { live: string | null; mine: string; now: number; hidden: boolean; typing: boolean; lastTouch: number; tried: { build: string; at: number } | null };

/** "none": up to date. "wait": newer version out, but not a good moment. "reload": go now. */
export function decide(m: Moment): "none" | "wait" | "reload" {
  if (!m.live || m.live === m.mine || m.mine === "dev") return "none";
  if (m.tried?.build === m.live && m.now - m.tried.at < RETRY_MS) return "none";
  if (m.typing) return "wait";
  return m.hidden || m.now - m.lastTouch >= IDLE_MS ? "reload" : "wait";
}

export async function liveBuild(): Promise<string | null> {
  try {
    const r = await fetch("/version", { cache: "no-store" });
    const b = r.ok ? ((await r.json()) as { build?: unknown }).build : null;
    return typeof b === "string" ? b : null;
  } catch {
    return null; // offline: try again later
  }
}

// ---- kept for this tab only, across the reload ----
const TRIED = "desk:update", PLACE = "desk:place";
const read = <T,>(k: string): T | null => {
  try { return JSON.parse(sessionStorage.getItem(k) ?? "null") as T | null; } catch { return null; }
};
const write = (k: string, v: unknown) => {
  try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the page just opens at the start */ }
};

export const lastTry = () => read<{ build: string; at: number }>(TRIED);

/** Returns false if the try can't be remembered, because then a bad release could reload for ever. */
export function reloadFor(build: string) {
  write(TRIED, { build, at: Date.now() });
  if (lastTry()?.build !== build) return false;
  window.location.reload();
  return true;
}

export type Place = { market: string; timeframe: string; tab: string; view: string; signalId: string | null; instrumentKey: string | null };
export const savePlace = (p: Place) => write(PLACE, p);

/** Where the reader was, only straight after an automatic update. Otherwise the app opens as usual. */
export function placeAfterUpdate(now = Date.now()): Place | null {
  const t = lastTry();
  return t && now - t.at < 30_000 ? read<Place>(PLACE) : null;
}
