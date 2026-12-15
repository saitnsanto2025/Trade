export function fmtPrice(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits = abs >= 10 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 5 : 8;
  return n.toLocaleString("en-US", { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits });
}

export function fmtMoney(n: number | null | undefined, currency: string) {
  if (n == null || !Number.isFinite(n)) return "—";
  const v = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${v}`;
}

export function fmtNum(n: number | null | undefined, digits = 2) {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function fmtPct(n: number | null | undefined, digits = 2, signed = false) {
  if (n == null || !Number.isFinite(n)) return "—";
  const s = n.toFixed(digits);
  return `${signed && n > 0 ? "+" : ""}${s}%`;
}

export function fmtDate(ms: number | null | undefined, withTime = false) {
  if (!ms) return "—";
  const d = new Date(ms);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: withTime ? undefined : "numeric",
    hour: withTime ? "2-digit" : undefined,
    minute: withTime ? "2-digit" : undefined,
  });
}

export function relTime(ms: number | null | undefined, now = Date.now()) {
  if (!ms) return "never";
  const diff = now - ms;
  const future = diff < 0;
  const a = Math.abs(diff);
  const m = Math.round(a / 60000);
  let s: string;
  if (m < 1) s = "just now";
  else if (m < 60) s = `${m} min`;
  else if (m < 60 * 36) s = `${Math.round(m / 60)} h`;
  else s = `${Math.round(m / 1440)} days`;
  if (s === "just now") return s;
  return future ? `in ${s}` : `${s} ago`;
}

export const MARKET_LABEL: Record<string, string> = {
  all: "All markets",
  deriv: "Deriv",
  us: "US stocks",
  nse: "NSE Kenya",
  crypto: "Crypto",
};

export const TIMEFRAMES = [
  { key: "4h", label: "4H", long: "4 hours" },
  { key: "1d", label: "1D", long: "1 day" },
  { key: "1w", label: "1W", long: "1 week" },
  { key: "1m", label: "1M", long: "1 month" },
  { key: "1y", label: "1Y", long: "1 year" },
] as const;

export function confidenceGrade(c: number) {
  if (c >= 75) return "High";
  if (c >= 60) return "Moderate";
  return "Low";
}
