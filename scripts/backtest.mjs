// Reruns the DCA cycle backtest and rewrites lib/cycle/backtest.json.
//   node scripts/backtest.mjs <folder with btc.json eth.json sol.json aave.json> [folder of other coins]
// Each file: { t:[ms], close:[], volume:[quote], mvrv:[], mcap:[], issuance:[], addresses:[] }, daily, nulls allowed.
// Runs the same engine and simulator the live platform uses. See docs/DCA_BACKTEST.md.
import fs from "node:fs";
import path from "node:path";
import { analyse } from "../lib/cycle/engine.ts";
import { simulate, steadyMix, PLAN } from "../lib/cycle/simulate.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Give the data folder.");
const ids = ["btc", "eth", "sol", "aave"];
// A coin with no file keeps its last published result. Only do that if the rule change can't affect it.
const have = ids.filter((a) => fs.existsSync(path.join(dir, `${a}.json`)));
const published = JSON.parse(fs.readFileSync(new URL("../lib/cycle/backtest.json", import.meta.url), "utf8"));
const S = Object.fromEntries(have.map((a) => [a, JSON.parse(fs.readFileSync(path.join(dir, `${a}.json`), "utf8"))]));
const at = (s, d) => { const i = s.t.findIndex((x) => x >= Date.parse(d)); return i < 0 ? s.t.length - 1 : i; };
const r2 = (x) => Math.round(x * 1000) / 1000;
const LONG = new Set(["SDCA_BUY", "LUMP_SUM", "DCA", "DCA_MANAGE", "DCA_SMALLCAPS"]);
const OUT = new Set(["SDCA_SELL", "CUT", "AVOID"]);
const PRICE_ONLY = ["sthmvrv", "vwap", "dayshigher", "mayer", "powerlaw"];

function run(only) {
  return Object.fromEntries(have.map((a) => [a, analyse(S[a], { bitcoin: a === "btc", only }).days]));
}
const all = run();
const priceOnly = run(PRICE_ONLY);

function shortOnly(close, days, from, to, cost = 0.002) {
  let w = 1, on = false;
  for (let i = from; i < to; i++) {
    const want = i > 0 && OUT.has(days[i - 1].phase);
    if (want !== on) { w *= 1 - cost; on = want; }
    if (on) w *= Math.max(0, 1 - (close[i + 1] / close[i] - 1));
  }
  return w;
}
const geoMean = (x) => Math.exp(x.reduce((a, b) => a + Math.log(b), 0) / x.length);
const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
/** The same period started on each of seven days, so orders fall on every weekday once. */
function week(s, days, x, y, cost = 0.002) {
  return Array.from({ length: 7 }, (_, k) => {
    const p = simulate(s.close, days, x + k, y, PLAN, cost), d = simulate(s.close, days, x + k, y, null, cost);
    const m = steadyMix(s.close, x + k, y, p.invested, cost);
    return { plan: p.multiple, dca: d.multiple, mix: m.multiple, pd: p.maxDrawdown, dd: d.maxDrawdown, md: m.maxDrawdown, inv: p.invested };
  });
}
function period(a, f, t, days = all[a], cost) {
  const s = S[a], x = at(s, f), y = at(s, t), w = week(s, days, x, y, cost), g = (k) => r2(geoMean(w.map((z) => z[k]))), v = (k) => r2(avg(w.map((z) => z[k])));
  return {
    from: f, to: new Date(s.t[y]).toISOString().slice(0, 10), plan: g("plan"), planLow: r2(Math.min(...w.map((z) => z.plan))), planHigh: r2(Math.max(...w.map((z) => z.plan))),
    planDrop: v("pd"), dca: g("dca"), dcaDrop: v("dd"), mix: g("mix"), mixDrop: v("md"), invested: v("inv"), short: r2(shortOnly(s.close, days, x, y)),
  };
}
const TEST = ["2022-01-01", "2026-12-31"];
const out = { generated: new Date().toISOString().slice(0, 10), costPerTrade: 0.002, test: {}, training: {}, starts: {}, priceOnly: {}, doubleCost: {} };
for (const a of ids) {
  if (!S[a]) {
    console.log(`${a}: no data file, keeping the published result to ${published.test[a].to}`);
    for (const k of ["test", "priceOnly", "doubleCost", "starts"]) out[k][a] = published[k][a];
    continue;
  }
  out.test[a] = period(a, ...TEST);
  const po = period(a, ...TEST, priceOnly[a]);
  out.priceOnly[a] = { plan: po.plan, planDrop: po.planDrop };
  out.doubleCost[a] = period(a, ...TEST, all[a], 0.004).plan;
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
// Other coins, including ones that collapsed: does it hold up beyond the four?
if (process.argv[3]) {
  const others = Object.fromEntries(fs.readdirSync(process.argv[3]).filter((f) => f.endsWith(".json")).map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(process.argv[3], f), "utf8"))]));
  const days = Object.fromEntries(Object.entries(others).map(([a, s]) => [a, analyse(s).days]));
  const summary = (set, starts, end) => {
    const per = {};
    for (const [a, s, d] of set) for (const f of starts) {
      const x = at(s, f), y = s.t.findIndex((t) => t >= end) < 0 ? s.t.length - 1 : s.t.findIndex((t) => t >= end);
      if (s.t[0] > Date.parse(f) || y - x < 500 || !d.slice(x, x + 30).some((q) => q.phase)) continue;
      (per[a] ??= []).push(...week(s, d, x, y));
    }
    const rows = Object.values(per).flat(), g = (k) => r2(geoMean(rows.map((r) => r[k]))), v = (k) => r2(avg(rows.map((r) => r[k])));
    const wins = (k) => Object.values(per).filter((rs) => geoMean(rs.map((r) => r.plan / r[k])) > 1).length;
    return { coins: Object.keys(per).length, plan: g("plan"), dca: g("dca"), mix: g("mix"), planDrop: v("pd"), dcaDrop: v("dd"), mixDrop: v("md"), beatDca: wins("dca"), beatMix: wins("mix") };
  };
  const list = Object.entries(others).map(([a, s]) => [a, s, days[a]]);
  out.wide = summary(list, Array.from({ length: 10 }, (_, k) => new Date(Date.UTC(2022, k * 3, 1)).toISOString().slice(0, 10)), Infinity);
  // Before 2022, with Bitcoin and Ethereum: the years the rules were chosen on.
  out.wide.before = summary([["btc", S.btc, all.btc], ["eth", S.eth, all.eth], ...list], ["2014-01-01", "2015-01-01", "2016-01-01", "2017-01-01", "2018-01-01", "2018-07-01", "2019-01-01", "2019-07-01", "2020-01-01"], Date.UTC(2021, 11, 31));
  console.log("wide", out.wide);
}
fs.writeFileSync(new URL("../lib/cycle/backtest.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
for (const k of ["test", "training"]) console.table(out[k]);
console.log(out.starts, out.priceOnly, out.doubleCost);
for (const a of have) { const d = all[a].at(-1); console.log(a, d.phase, d.score?.toFixed(1), LONG.has(d.phase) ? "long" : "not long"); }
