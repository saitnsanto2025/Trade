/**
 * Exchange rates for the Currency tab. Rates are stored as units of each
 * currency for one US dollar, so shillings to anything and back are one division.
 * Main source: Frankfurter (central bank rates). Backup: ExchangeRate-API.
 */
export type Rate = { code: string; rate: number; date: string; name: string | null; symbol: string | null; type: string };
export type Money = { code: string; name: string; symbol: string | null; rate: number; date: string };
export const RANGES = { "1m": 31, "3m": 92, "1y": 366 } as const;
export type Range = keyof typeof RANGES;
export type Point = { date: string; kes: number };

export const RATES_URL = "https://api.frankfurter.dev/v2/rates?base=USD";
export const NAMES_URL = "https://api.frankfurter.dev/v2/currencies";
export const BACKUP_URL = "https://open.er-api.com/v6/latest/USD";

const DAY = 86_400_000;
const CODE = /^[A-Z]{3,4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_MONEY: Record<string, string> = { XAU: "metal", XAG: "metal", XPT: "metal", XPD: "metal", BTC: "crypto", ETH: "crypto", SOL: "crypto", XRP: "crypto", USDT: "crypto", USDC: "crypto" };
const good = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/** A reply is used only when it is whole: shillings in it, and most of the world. */
function whole(rates: Rate[]) {
  const kes = rates.find((r) => r.code === "KES");
  if (!kes || rates.length < 100) return null;
  return rates.some((r) => r.code === "USD") ? rates : [...rates, { code: "USD", rate: 1, date: kes.date, name: null, symbol: null, type: "currency" }];
}
const bare = (code: string, rate: number, date: string): Rate => ({ code, rate, date, name: null, symbol: null, type: NOT_MONEY[code] ?? "currency" });

export function parseRates(raw: unknown): Rate[] | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<string, Rate>();
  for (const r of raw as Record<string, unknown>[]) {
    if (r?.base === "USD" && typeof r.quote === "string" && CODE.test(r.quote) && good(r.rate) && DATE.test(String(r.date))) out.set(r.quote, bare(r.quote, r.rate, String(r.date)));
  }
  return whole([...out.values()]);
}

export function parseBackup(raw: unknown): Rate[] | null {
  const r = raw as { result?: string; base_code?: string; time_last_update_unix?: number; rates?: Record<string, unknown> } | null;
  if (r?.result !== "success" || r.base_code !== "USD" || !r.rates || !good(r.time_last_update_unix)) return null;
  const date = new Date(r.time_last_update_unix * 1000).toISOString().slice(0, 10);
  return whole(Object.entries(r.rates).flatMap(([code, rate]) => (CODE.test(code) && good(rate) ? [bare(code, rate, date)] : [])));
}

export function addNames(rates: Rate[], raw: unknown): Rate[] {
  const names = new Map((Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []).map((c) => [c?.iso_code, c]));
  const text = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 80) : null);
  return rates.map((r) => {
    const c = names.get(r.code);
    return c ? { ...r, name: text(c.name) ?? r.name, symbol: text(c.symbol) ?? r.symbol, type: text(c.type) ?? r.type } : r;
  });
}

/**
 * New rates over the stored ones. An older rate never replaces a newer one, and
 * a currency missing from one reply keeps its last rate, with its own date, for 60 days.
 */
export function mergeRates(old: Rate[], fresh: Rate[], now: number): Rate[] {
  const all = new Map(old.filter((r) => now - Date.parse(r.date) < 60 * DAY).map((r) => [r.code, r]));
  for (const r of fresh) {
    const was = all.get(r.code);
    if (was && was.date > r.date) continue;
    all.set(r.code, { ...r, name: r.name ?? was?.name ?? null, symbol: r.symbol ?? was?.symbol ?? null, type: was && r.name === null ? was.type : r.type });
  }
  return [...all.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}

/** KES per unit of `code`, oldest first. Asked for the stronger way round, so weak currencies keep their digits. */
export const historyUrl = (code: string, range: Range, weak: boolean, now: number) =>
  `https://api.frankfurter.dev/v2/rates?from=${new Date(now - RANGES[range] * DAY).toISOString().slice(0, 10)}&base=${weak ? "KES" : code}&quotes=${weak ? code : "KES"}`;

export function parseHistory(raw: unknown, weak: boolean): Point[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .flatMap((r) => (good(r?.rate) && DATE.test(String(r.date)) ? [{ date: String(r.date), kes: weak ? 1 / r.rate : r.rate }] : []))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Shillings for one unit. */
export const kesPer = (m: { rate: number }, kes: { rate: number }) => kes.rate / m.rate;
export const convert = (amount: number, m: { rate: number }, kes: { rate: number }, fromKes: boolean) => (fromKes ? amount / kesPer(m, kes) : amount * kesPer(m, kes));

/** Two decimals, or enough digits to mean something when the amount is tiny. */
export function fmtAmount(n: number) {
  if (!Number.isFinite(n)) return "0.00";
  const a = Math.abs(n);
  const digits = a === 0 || a >= 1 ? 2 : Math.min(12, 3 - Math.floor(Math.log10(a)));
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.max(2, digits) });
}

/** What was typed, as a number: "1,250.50" is 1250.5. Null when it isn't an amount. */
export function readAmount(text: string) {
  const s = text.replace(/[,\s]/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return n <= 1e15 ? n : null;
}

// Shared currencies can't be found from their code, so their countries are listed for the search.
const USED_IN: Record<string, string> = {
  EUR: "Austria Belgium Bulgaria Croatia Cyprus Estonia Finland France Germany Greece Ireland Italy Latvia Lithuania Luxembourg Malta Netherlands Holland Portugal Slovakia Slovenia Spain Monaco Vatican Kosovo Montenegro Andorra San Marino",
  USD: "America Ecuador El Salvador Panama Puerto Rico Timor-Leste Zimbabwe Marshall Islands Micronesia Palau",
  GBP: "England Scotland Wales Britain UK",
  XOF: "Benin Burkina Faso Ivory Coast Côte d'Ivoire Guinea-Bissau Mali Niger Senegal Togo",
  XAF: "Cameroon Central African Republic Chad Congo Equatorial Guinea Gabon",
  XCD: "Antigua Barbuda Dominica Grenada Saint Kitts Nevis Saint Lucia Saint Vincent Anguilla Montserrat",
  XPF: "French Polynesia Tahiti New Caledonia Wallis Futuna",
  XCG: "Curaçao Curacao Sint Maarten",
  AUD: "Kiribati Nauru Tuvalu", CHF: "Liechtenstein", DKK: "Greenland Faroe", AED: "Dubai Abu Dhabi", CNY: "yuan", ILS: "Palestine", ZAR: "Lesotho Namibia Eswatini",
};
const regionOf = (code: string) => (code.startsWith("X") || code === "ANG" ? null : code.slice(0, 2));
const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
const names = new Intl.DisplayNames(["en"], { type: "currency", fallback: "none" });
export const countryOf = (code: string) => {
  const r = regionOf(code);
  return r ? (regions.of(r) ?? null) : null;
};
export const flagOf = (code: string) => (countryOf(code) ? String.fromCodePoint(...[...regionOf(code)!].map((c) => 0x1f1a5 + c.charCodeAt(0))) : null);
export const nameOf = (code: string, name: string | null) => name ?? names.of(code) ?? code;

/** Currencies matching a search by code, name or country; the best match first. */
export function findMoney<T extends { code: string; name: string }>(list: T[], text: string): T[] {
  const q = text.trim().toLowerCase();
  if (!q) return list;
  const score = (m: T) => {
    const country = (countryOf(m.code) ?? "").toLowerCase();
    if (m.code.toLowerCase() === q) return 0;
    if (m.code.toLowerCase().startsWith(q)) return 1;
    if (country.startsWith(q) || m.name.toLowerCase().startsWith(q)) return 2;
    return `${m.name} ${country} ${USED_IN[m.code] ?? ""}`.toLowerCase().includes(q) ? 3 : 9;
  };
  return list.map((m) => ({ m, s: score(m) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s).map((x) => x.m);
}
