// Would market mood or US money supply improve the crypto score?
//   node scripts/ideas.mjs <four coins> <other coins> <folder with fear-greed.json WALCL.csv M2SL.csv>
//   node scripts/ideas.mjs <four coins> <other coins> --check     tests the test itself on made-up data
// The rules and pass marks are fixed in docs/NEXT_TEST.md. Don't change either after seeing a result.
import fs from "node:fs";
import path from "node:path";
import { analyse, DEFAULTS, phaseOf, trailingRank } from "../lib/cycle/engine.ts";
import { PLAN, simulate } from "../lib/cycle/simulate.ts";

const DAY = 86_400_000;
const PERIODS = { before: ["2019-03-01", "2022-01-01"], after: ["2022-01-01", "2030-01-01"] };
const RUNS = 1000, GAP = 30, MAX_EXTRA_FALL = 0.02, IDEAS = 3;
const MARK = 0.05 / IDEAS; // three tries, so each must be three times as convincing
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

/** One value a day from dated values, each usable only `lag` days after its date and for at most `keep` days. */
export function daily(points, t0, t1, lag, keep) {
  const p = [...points].sort((a, b) => a.t - b.t);
  const out = [];
  let i = -1;
  for (let t = t0; t <= t1; t += DAY) {
    while (i + 1 < p.length && p[i + 1].t + lag * DAY <= t) i++;
    out.push(i >= 0 && t - p[i].t <= (lag + keep) * DAY ? p[i].v : null);
  }
  return out;
}
const yearGrowth = (x) => x.map((v, i) => (v != null && i >= 365 && x[i - 365] ? v / x[i - 365] - 1 : null));
const average30 = (x) => x.map((_, i) => { const w = x.slice(Math.max(0, i - 29), i + 1).filter((v) => v != null); return w.length >= 20 ? mean(w) : null; });
const rank = (x) => trailingRank(x, DEFAULTS.window, DEFAULTS.minHistory);

export function readFred(text) {
  return text.trim().split(/\r?\n/).slice(1).flatMap((line) => {
    const [d, v] = line.split(",");
    const t = Date.parse(d), n = Number(v);
    return Number.isFinite(t) && v !== "" && v !== "." && Number.isFinite(n) ? [{ t, v: n }] : [];
  });
}
export function readMood(text) {
  return JSON.parse(text).data.map((x) => ({ t: Math.floor(Number(x.timestamp) / 86400) * DAY, v: Number(x.value) }));
}

/** v3's score with one more indicator that counts once. */
export function withIdea(days, extra) {
  return days.map((d, i) => {
    const x = extra[i];
    if (d.score == null || d.up == null || x == null) return { phase: d.phase };
    let n = 0;
    for (const [k, v] of Object.entries(d.ranks)) if (v != null) n += k === "nupl" ? DEFAULTS.nupl : 1;
    return { phase: phaseOf((d.score * n + x) / (n + 1), d.up, d.sinceFlip, DEFAULTS) };
  });
}

function result(close, phases, from, to) {
  const w = Array.from({ length: 7 }, (_, k) => simulate(close, phases, from + k, to, PLAN));
  return { gain: mean(w.map((r) => Math.log(r.multiple))), fall: mean(w.map((r) => r.maxDrawdown)) };
}

/** `lists`: extra score (0 cheap .. 100 expensive) by day, from `t0`. */
function judge(coins, t0, score, rand) {
  const valid = score.flatMap((v, i) => (v == null ? [] : [i]));
  if (!valid.length) throw new Error("No usable values in this series.");
  const lo = valid[0], len = valid.at(-1) - lo + 1;
  const at = (t, shift) => { const i = Math.round((t - t0) / DAY) - lo; return i < 0 || i >= len ? null : score[lo + ((i + shift) % len)]; };
  const out = {};
  for (const [name, [f, e]] of Object.entries(PERIODS)) {
    const set = coins.flatMap((c) => {
      const x = c.s.t.findIndex((t) => t >= Date.parse(f)), z = c.s.t.findIndex((t) => t >= Date.parse(e)), y = z < 0 ? c.s.t.length - 1 : z;
      if (x < 1 || c.s.t[0] > Date.parse(f) || y - x < 700 || !c.days[x - 1].phase || c.s.close.slice(x, y + 1).some((p) => !(p > 0))) return [];
      return [{ id: c.id, close: c.s.close.slice(x - 1, y + 1), days: c.days.slice(x - 1, y + 1), t: c.s.t.slice(x - 1, y + 1) }];
    });
    const run = (shift) => set.map((o) => result(o.close, withIdea(o.days, o.t.map((t) => at(t, shift))), 1, o.close.length - 1));
    const base = set.map((o) => result(o.close, o.days, 1, o.close.length - 1));
    const real = run(0);
    const lift = real.map((r, i) => r.gain - base[i].gain);
    const need = mean(lift);
    let asGood = 1;
    for (let n = 0; n < RUNS; n++) {
      const r = run(GAP + Math.floor(rand() * (len - 2 * GAP)));
      if (mean(r.map((x, i) => x.gain - base[i].gain)) >= need) asGood++;
    }
    const better = lift.filter((x) => x > 1e-9).length, worse = lift.filter((x) => x < -1e-9).length;
    out[name] = {
      coins: set.length, change: Math.exp(need) - 1, better, worse,
      extraFall: mean(real.map((r, i) => r.fall - base[i].fall)), luck: asGood / (RUNS + 1),
    };
    out[name].pass = need > 0 && better > set.length / 2 && out[name].extraFall <= MAX_EXTRA_FALL && out[name].luck <= MARK;
  }
  return { ...out, pass: out.before.pass && out.after.pass };
}

const rng = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const show = (name, r) => {
  for (const k of ["before", "after"]) {
    const x = r[k];
    console.log(`${name.padEnd(28)} ${k.padEnd(6)} ${String(x.coins).padStart(2)} coins  change ${(x.change * 100).toFixed(1).padStart(6)}%  better ${x.better}, worse ${x.worse}  worst fall ${(x.extraFall * 100).toFixed(1)} points  luck ${(x.luck * 100).toFixed(1)}%  ${x.pass ? "pass" : "fail"}`);
  }
  console.log(`${name.padEnd(28)} ${r.pass ? "PASSED" : "REJECTED"}\n`);
};

if (process.argv[1]?.endsWith("ideas.mjs")) {
  const [four, others, data] = process.argv.slice(2);
  if (!data) throw new Error("Give the four coins' folder, the other coins' folder, and the data folder or --check.");
  const load = (d) => fs.readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => ({ id: f.slice(0, -5), s: JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) }));
  const coins = [...load(four), ...load(others)].map((c) => ({ ...c, days: analyse(c.s, { bitcoin: c.id === "btc" }).days }));
  const t0 = Date.UTC(2010, 0, 1), t1 = Math.max(...coins.map((c) => c.s.t.at(-1)));
  if (data === "--check") {
    const btc = coins.find((c) => c.id === "btc").s, px = new Map(btc.t.map((t, i) => [t, btc.close[i]]));
    const span = Array.from({ length: (t1 - t0) / DAY + 1 }, (_, i) => t0 + i * DAY);
    // Knows Bitcoin's next 60 days: the test must let it through.
    show("Check: sees the future", judge(coins, t0, rank(span.map((t) => { const a = px.get(t), b = px.get(t + 60 * DAY) ?? btc.close.at(-1); return a ? -(b / a) : null; })), rng(1)));
    // Slow random waves that mean nothing: the test should stop nearly all of them.
    let passed = 0;
    const N = 20;
    for (let k = 0; k < N; k++) {
      const r = rng(100 + k * 7919);
      let v = 0;
      const wave = span.map(() => (v = v * 0.985 + r() - 0.5));
      if (judge(coins, t0, rank(wave), rng(k + 2)).pass) passed++;
    }
    console.log(`Meaningless series let through: ${passed} of ${N}`);
  } else {
    const file = (f) => fs.readFileSync(path.join(data, f), "utf8");
    const flip = (x) => x.map((v) => (v == null ? null : 100 - v)); // fast money growth counts as a reason to buy
    show("Fear & Greed", judge(coins, t0, rank(average30(daily(readMood(file("fear-greed.json")), t0, t1, 0, 3))), rng(1)));
    show("Fed balance sheet growth", judge(coins, t0, flip(rank(yearGrowth(daily(readFred(file("WALCL.csv")), t0, t1, 7, 14)))), rng(2)));
    show("M2 money supply growth", judge(coins, t0, flip(rank(yearGrowth(daily(readFred(file("M2SL.csv")), t0, t1, 60, 45)))), rng(3)));
  }
}
