// Is the DCA plan's timing better than luck? Rewrites lib/cycle/luck.json.
//   node scripts/luck.mjs <folder with btc.json eth.json sol.json aave.json> <folder of other coins>
// Same file format as scripts/backtest.mjs.
//
// Each random run keeps the plan's own phases, in order and for as long as they
// really lasted, but slides them to a random point in the period (wrapping
// round). All coins in a run slide together, because coins move together. If
// many random runs do as well as the real one, the timing shows no skill.
import fs from "node:fs";
import path from "node:path";
import { analyse, RULES_VERSION } from "../lib/cycle/engine.ts";
import { PLAN, simulate } from "../lib/cycle/simulate.ts";

const [dir, others] = process.argv.slice(2);
if (!dir || !others) throw new Error("Give the data folder and the folder of other coins.");
const load = (d, a) => [a, JSON.parse(fs.readFileSync(path.join(d, `${a}.json`), "utf8"))];
const RUNS = 1000, GAP = 30;
let seed = 7;
const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const r3 = (x) => Math.round(x * 1000) / 1000;

function prepare([id, s], from, to) {
  const x = s.t.findIndex((t) => t >= Date.parse(from));
  const e = s.t.findIndex((t) => t >= Date.parse(to));
  const y = e < 0 ? s.t.length - 1 : e;
  if (x < 1 || s.t[0] > Date.parse(from) || y - x < 900) return null;
  const phases = analyse(s, { bitcoin: id === "btc" }).days.slice(x - 1, y + 1).map((d) => ({ phase: d.phase }));
  const close = s.close.slice(x - 1, y + 1);
  if (!phases[0].phase || close.some((c) => !(c > 0))) return null;
  return { id, close, phases, end: s.t[y] };
}
/** Averaged over all seven weekdays. */
function result(o, phases) {
  const w = Array.from({ length: 7 }, (_, k) => simulate(o.close, phases, 1 + k, o.close.length - 1, PLAN));
  return { gain: mean(w.map((r) => Math.log(r.multiple))), fall: mean(w.map((r) => r.maxDrawdown)) };
}
function slide(p, f) {
  const n = p.length, k = GAP + Math.floor(f * (n - 2 * GAP));
  return p.map((_, i) => p[(i + k) % n]);
}
function test(list, from, to) {
  const set = list.map((x) => prepare(x, from, to)).filter(Boolean);
  const real = set.map((o) => result(o, o.phases));
  const runs = Array.from({ length: RUNS }, () => { const f = random(); return set.map((o) => result(o, slide(o.phases, f))); });
  const share = (ok) => r3((runs.filter(ok).length + 1) / (RUNS + 1)); // the real run counts as one of them
  const all = (r, k) => mean(r.map((x) => x[k]));
  const middle = runs.map((r) => all(r, "gain")).sort((a, b) => a - b)[RUNS >> 1];
  return {
    coins: set.length, from, to: new Date(Math.max(...set.map((o) => o.end))).toISOString().slice(0, 10),
    plan: r3(Math.exp(all(real, "gain"))), random: r3(Math.exp(middle)),
    asGood: share((r) => all(r, "gain") >= all(real, "gain")),
    asSafe: share((r) => all(r, "fall") <= all(real, "fall")),
    each: set.length <= 4 ? Object.fromEntries(set.map((o, i) => [o.id, share((r) => r[i].gain >= real[i].gain)])) : undefined,
  };
}
const four = ["btc", "eth", "sol", "aave"].map((a) => load(dir, a));
const rest = fs.readdirSync(others).filter((f) => f.endsWith(".json")).map((f) => load(others, f.slice(0, -5)));
const out = {
  rules: RULES_VERSION, runs: RUNS,
  four: test(four, "2022-01-01", "2030-01-01"),
  others: test(rest, "2022-01-01", "2030-01-01"),
  before: test(four.slice(0, 2), "2017-07-01", "2022-01-01"),
};
fs.writeFileSync(new URL("../lib/cycle/luck.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
