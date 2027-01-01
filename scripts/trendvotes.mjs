// Would averaging several trend indicators beat the single 100-day average?
//   node scripts/trendvotes.mjs <four coins> <other coins>
// Rules, pass marks and results: docs/TREND_TEST.md. Don't change them after seeing a result.
import fs from "node:fs";
import path from "node:path";
import { analyse, DEFAULTS, phaseOf } from "../lib/cycle/engine.ts";
import { PLAN, simulate } from "../lib/cycle/simulate.ts";
import { votes } from "../lib/cycle/trend.ts";

const PERIODS = {
  "before 2022": { starts: ["2014-01-01", "2015-01-01", "2016-01-01", "2017-01-01", "2018-01-01", "2018-07-01", "2019-01-01", "2019-07-01", "2020-01-01"], end: "2021-12-31" },
  "2022 on": { starts: Array.from({ length: 10 }, (_, k) => new Date(Date.UTC(2022, k * 3, 1)).toISOString().slice(0, 10)), end: "2030-01-01" },
};
const DAY = 86_400_000, BLOCK = 90, RUNS = 10_000, IDEAS = 3, MARK = 0.05 / IDEAS;
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

const IDEA = {
  "Simple average": { w: [1, 1, 1, 1, 1], need: 1e-9 },
  "Neutral keeps the last trend": { w: [1, 1, 1, 1, 1], need: 0.6 - 1e-9 },
  "100-day average counts twice": { w: [2, 1, 1, 1, 1], need: 1e-9 },
};
function phases(days, v, { w, need }) {
  let up = null, flip = -Infinity;
  const all = w.reduce((a, b) => a + b);
  return days.map((d, i) => {
    if (v[i]) {
      const s = v[i].reduce((a, x, k) => a + x * w[k], 0) / all;
      const now = s >= need ? true : s <= -need ? false : up;
      if (up !== null && now !== up) flip = i;
      up = now;
    }
    return { phase: d.score == null || up == null ? null : phaseOf(d.score, up, i - flip, DEFAULTS) };
  });
}
const rng = (x) => () => (x = (x * 16807) % 2147483647) / 2147483647;

/** Daily log growth of the pot without the savings paid in. */
function growth(close, days, from, to) {
  const r = simulate(close, days, from, to, PLAN);
  return r.worthPerDay.slice(1).map((v, i) => Math.log((v - ((i + 1) % 7 === 0 ? 100 : 0)) / r.worthPerDay[i]));
}

if (process.argv[1]?.endsWith("trendvotes.mjs")) {
  const load = (d) => fs.readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => ({ id: f.slice(0, -5), s: JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) }));
  const coins = [...load(process.argv[2]), ...load(process.argv[3])].map((c) => ({ ...c, days: analyse(c.s, { bitcoin: c.id === "btc" }).days, v: votes(c.s.close) }));
  for (const [name, idea] of Object.entries(IDEA)) {
    let passed = true;
    for (const [period, { starts, end }] of Object.entries(PERIODS)) {
      const lift = [], fall = [], blocks = new Map();
      for (const c of coins) {
        const t = c.s.t, z = t.findIndex((x) => x >= Date.parse(end)), y = z < 0 ? t.length - 1 : z, next = phases(c.days, c.v, idea);
        const live = [], new_ = []; let first = true;
        for (const f of starts) {
          const x = t.findIndex((d) => d >= Date.parse(f));
          if (x < 0 || t[0] > Date.parse(f) || y - x < 500 || !c.days.slice(x, x + 30).some((d) => d.phase)) continue;
          for (let k = 0; k < 7; k++) { live.push(simulate(c.s.close, c.days, x + k, y, PLAN)); new_.push(simulate(c.s.close, next, x + k, y, PLAN)); }
          if (first) for (let k = 0; k < 7; k++) {
            const a = growth(c.s.close, c.days, x + k, y), b = growth(c.s.close, next, x + k, y);
            b.forEach((g, i) => { const at = Math.floor(t[x + k + i + 1] / DAY); const q = blocks.get(at) ?? { sum: 0, ids: new Set() }; q.sum += (g - a[i]) / 7; q.ids.add(c.id); blocks.set(at, q); });
          }
          first = false;
        }
        if (!live.length) continue;
        lift.push(mean(new_.map((r, i) => Math.log(r.multiple / live[i].multiple))));
        fall.push(mean(new_.map((r, i) => r.maxDrawdown - live[i].maxDrawdown)));
      }
      // All coins share each block, because they move together.
      const by = new Map();
      for (const [d, q] of blocks) by.set(Math.floor(d / BLOCK), (by.get(Math.floor(d / BLOCK)) ?? 0) + q.sum / q.ids.size);
      const x = [...by.values()], real = x.reduce((a, b) => a + b, 0), rand = rng(7);
      let asGood = 1;
      for (let n = 0; n < RUNS; n++) if (x.reduce((a, b) => a + (rand() < 0.5 ? b : -b), 0) >= real) asGood++;
      const luck = asGood / (RUNS + 1), better = lift.filter((v) => v > 1e-4).length, worse = lift.filter((v) => v < -1e-4).length;
      const ok = mean(lift) > 0 && better > lift.length / 2 && mean(fall) <= 0.02 && luck <= MARK;
      passed &&= ok;
      console.log(`${name.padEnd(30)} ${period.padEnd(12)} ${lift.length} coins  ${(100 * (Math.exp(mean(lift)) - 1)).toFixed(1)}%  better ${better}, worse ${worse}  fall ${(100 * mean(fall)).toFixed(1)}  luck ${(100 * luck).toFixed(1)}% (${x.length} blocks)  ${ok ? "pass" : "fail"}`);
    }
    console.log(`${name.padEnd(30)} ${passed ? "PASSED" : "REJECTED"}\n`);
  }
}
