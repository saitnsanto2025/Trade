// Reruns the DCA cycle backtest and rewrites lib/cycle/backtest.json.
//   node scripts/backtest.mjs <folder with btc.json eth.json sol.json aave.json>
// Each file: { t:[ms], close:[], volume:[quote], mvrv:[], mcap:[], issuance:[], addresses:[] }, daily, nulls allowed.
// Runs the same engine and simulator the live platform uses. See docs/DCA_BACKTEST.md.
import fs from "node:fs";
import path from "node:path";
import { analyse } from "../lib/cycle/engine.ts";
import { simulate, PLAN } from "../lib/cycle/simulate.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Give the data folder.");
const ids = ["btc", "eth", "sol", "aave"];
const S = Object.fromEntries(ids.map((a) => [a, JSON.parse(fs.readFileSync(path.join(dir, `${a}.json`), "utf8"))]));
const at = (s, d) => { const i = s.t.findIndex((x) => x >= Date.parse(d)); return i < 0 ? s.t.length - 1 : i; };
const r2 = (x) => Math.round(x * 1000) / 1000;
const LONG = new Set(["SDCA_BUY", "LUMP_SUM", "DCA", "DCA_MANAGE"]);
const OUT = new Set(["SDCA_SELL", "CUT", "AVOID"]);
const PRICE_ONLY = ["sthmvrv", "vwap", "dayshigher", "mayer", "powerlaw"];

function run(only) {
  const b = analyse(S.btc, { bitcoin: true, only });
  const market = new Map(S.btc.t.flatMap((t, i) => (b.days[i].score == null ? [] : [[t, b.days[i].score]])));
  return Object.fromEntries(ids.map((a) => [a, a === "btc" ? b.days : analyse(S[a], { market, only }).days]));
}
const all = run();
const priceOnly = run(PRICE_ONLY);

/** Plain weekly buying, but always holding this fixed share in cash: same exposure as the plan, no timing. */
function mix(close, from, to, share, cost = 0.002) {
  let cash = 0, coins = 0, saved = 0, idx = 1, peak = 1, dd = 0, prev = 0;
  for (let i = from; i <= to; i++) {
    const px = close[i], w = cash + coins * px;
    if (prev > 0) { idx *= w / prev; peak = Math.max(peak, idx); dd = Math.max(dd, 1 - idx / peak); }
    if ((i - from) % 7 === 0) {
      cash += 100; saved += 100;
      const d = share * (cash + coins * px) - coins * px;
      cash -= d + Math.abs(d) * cost; coins += d / px;
    }
    prev = cash + coins * px;
  }
  return { multiple: prev / saved, maxDrawdown: dd };
}
function shortOnly(close, days, from, to, cost = 0.002) {
  let w = 1, on = false;
  for (let i = from; i < to; i++) {
    const want = i > 0 && OUT.has(days[i - 1].phase);
    if (want !== on) { w *= 1 - cost; on = want; }
    if (on) w *= Math.max(0, 1 - (close[i + 1] / close[i] - 1));
  }
  return w;
}
function period(a, f, t, days = all[a]) {
  const s = S[a], x = at(s, f), y = at(s, t);
  const p = simulate(s.close, days, x, y, PLAN), d = simulate(s.close, days, x, y, null);
  const m = mix(s.close, x, y, p.invested);
  return {
    from: f, to: new Date(s.t[y]).toISOString().slice(0, 10),
    plan: r2(p.multiple), planDrop: r2(p.maxDrawdown), dca: r2(d.multiple), dcaDrop: r2(d.maxDrawdown),
    mix: r2(m.multiple), mixDrop: r2(m.maxDrawdown), invested: r2(p.invested), short: r2(shortOnly(s.close, days, x, y)),
  };
}
const TEST = ["2022-01-01", "2026-12-31"];
const out = { generated: new Date().toISOString().slice(0, 10), costPerTrade: 0.002, test: {}, training: {}, starts: {}, priceOnly: {}, doubleCost: {} };
for (const a of ids) {
  out.test[a] = period(a, ...TEST);
  const po = period(a, ...TEST, priceOnly[a]);
  out.priceOnly[a] = { plan: po.plan, planDrop: po.planDrop };
  const s = S[a], x = at(s, TEST[0]), y = at(s, TEST[1]);
  out.doubleCost[a] = r2(simulate(s.close, all[a], x, y, PLAN, 0.004).multiple);
  // Start in any month from Jan 2022 to Dec 2024: how often did the plan beat plain weekly buying?
  let n = 0, more = 0, safer = 0;
  for (let k = 0; k < 36; k++) {
    const f = new Date(Date.UTC(2022, k, 1)).toISOString().slice(0, 10);
    const p = period(a, f, TEST[1]);
    n++; if (p.plan > p.dca) more++; if (p.planDrop < p.dcaDrop) safer++;
  }
  out.starts[a] = { starts: n, higherReturn: more, smallerDrop: safer };
}
out.training.btc1 = period("btc", "2013-01-01", "2017-12-31");
out.training.btc2 = period("btc", "2018-01-01", "2021-12-31");
out.training.eth = period("eth", "2017-01-01", "2021-12-31");
fs.writeFileSync(new URL("../lib/cycle/backtest.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
for (const k of ["test", "training"]) console.table(out[k]);
console.log(out.starts, out.priceOnly, out.doubleCost);
for (const a of ids) { const d = all[a].at(-1); console.log(a, d.phase, d.score?.toFixed(1), LONG.has(d.phase) ? "long" : "not long"); }
