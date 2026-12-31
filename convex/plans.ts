import { v } from "convex/values";
import type { Phase } from "../lib/cycle/engine";
import { replay, weeklyAt, weekOf, weekOrder, type Entry } from "../lib/cycle/myplan";
import { COINS, PHASES, tracked } from "../lib/cycle/assets";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { approvedProfile, requireApproved } from "./lib/access";
import { DEFAULT_PREFS, deliverTo } from "./notifications";

/* Each person's own weekly DCA plan. Records only: nothing here places a trade. */

const DAY = 86_400_000;
const MAX_PLANS = 40;
const STALE_DAYS = { crypto: 3, us: 7, nse: 7 } as const;

const amount = (x: number, name: string) => {
  if (!Number.isFinite(x) || x < 0 || x > 1e12) throw new Error(`${name} must be zero or more.`);
  return x;
};

async function entriesOf(ctx: QueryCtx, planId: Id<"dcaPlans">) {
  return await ctx.db.query("dcaEntries").withIndex("by_plan_at", (q) => q.eq("planId", planId)).collect();
}
const cycleRow = (ctx: QueryCtx, key: string) =>
  ctx.db.query("cycle").withIndex("by_key", (q) => q.eq("key", key)).unique();

/** The live signal, or why there isn't a usable one. Old prices never produce an order. */
function live(c: Doc<"cycle"> | null, now: number) {
  if (!c?.phase || !c.price || !c.asOf) return { turnover: c?.turnover ?? null, phase: null, price: c?.price ?? null, cutDue: false, warning: null, problem: c?.problem ?? "No signal yet." };
  if (now - c.asOf > (STALE_DAYS[c.market] + 1) * DAY) return { turnover: c?.turnover ?? null, phase: null, price: c.price, cutDue: false, warning: null, problem: "Prices are out of date, so there is no order this week." };
  return { turnover: c?.turnover ?? null, phase: c.phase as Phase, price: c.price, cutDue: c.cutSince !== undefined, warning: c.problem ?? c.note ?? null, problem: null };
}

/** Where a plan stands now, and this week's order if nothing is recorded yet. */
async function standing(ctx: QueryCtx, plan: Doc<"dcaPlans">, now: number) {
  const entries = await entriesOf(ctx, plan._id);
  const l = live(await cycleRow(ctx, plan.key), now);
  const s = replay(plan, entries as Entry[], now);
  const week = weekOf(now);
  const weekly = weeklyAt(plan, week);
  const recorded = entries.filter((e) => e.at >= week && e.kind !== "fix" && e.kind !== "split");
  // Until a split is confirmed, the count and the price are on different scales.
  const order = l.phase && l.price && !plan.split ? weekOrder(l.phase, l.cutDue, s, weekly, l.price) : null;
  return { entries, l, s, weekly, recorded, order };
}

export const mine = query({
  args: { now: v.number() }, // the caller's clock, rounded, so the result stays cacheable
  handler: async (ctx, { now }) => {
    const p = await approvedProfile(ctx);
    if (!p) return null;
    const plans = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId)).collect();
    const out = [];
    for (const plan of plans) {
      const { entries, l, s, weekly, recorded, order } = await standing(ctx, plan, now);
      const sum = (k: "buy" | "sell") => recorded.filter((e) => e.kind === k).reduce((a, e) => a + e.money, 0);
      out.push({
        id: plan._id, key: plan.key, market: plan.market, symbol: plan.symbol, name: plan.name, currency: plan.currency,
        weekly, phase: l.phase, price: l.price, problem: l.problem, warning: l.warning, split: plan.split ?? null, turnover: l.turnover, ...s,
        order: recorded.length ? null : order,
        done: recorded.length ? { bought: sum("buy"), sold: sum("sell") } : null,
        // The test trades once a week, so a turn after this week's order waits for Monday.
        sellNext: recorded.length > 0 && !!order?.all,
        entries: entries.slice(-15).reverse().map((e) => ({ id: e._id, kind: e.kind, at: e.at, money: e.money, units: e.units })),
        records: entries.length,
      });
    }
    return out;
  },
});

/** Everything a plan can be made for. */
export const choices = query({
  args: {},
  handler: async (ctx) => {
    if (!(await approvedProfile(ctx))) return null;
    const out = [];
    for (const m of ["crypto", "us", "nse"] as const) {
      const rows = await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", m)).collect();
      out.push(...rows.filter((r) => r.price && tracked(m, r.symbol)).map((r) => ({ key: r.key, market: m, symbol: r.symbol, name: r.name, currency: r.currency })));
    }
    return out;
  },
});

export const save = mutation({
  args: { key: v.string(), weekly: v.number(), startCash: v.optional(v.number()), startUnits: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const p = await requireApproved(ctx);
    amount(a.weekly, "The weekly amount");
    const week = weekOf(Date.now());
    const old = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId).eq("key", a.key)).unique();
    if (old) {
      // Past weeks keep the amount they had.
      await ctx.db.patch(old._id, { rates: [...old.rates.filter((r) => r.week < week), { week, weekly: a.weekly }] });
      return old._id;
    }
    const all = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId)).collect();
    if (all.length >= MAX_PLANS) throw new Error(`You can follow up to ${MAX_PLANS} plans.`);
    const c = await cycleRow(ctx, a.key);
    if (!c?.price) throw new Error("There is no price for that yet.");
    return await ctx.db.insert("dcaPlans", {
      userId: p.userId, key: c.key, market: c.market, symbol: c.symbol, name: c.name, currency: c.currency,
      startWeek: week, startCash: amount(a.startCash ?? 0, "Cash"), startUnits: amount(a.startUnits ?? 0, "What you own"),
      startPrice: c.price, rates: [{ week, weekly: a.weekly }], prices: [{ week, price: c.price }], anchor: { t: c.asOf ?? 0, price: c.price },
    });
  },
});

async function own(ctx: MutationCtx, id: Id<"dcaPlans">) {
  const p = await requireApproved(ctx);
  const plan = await ctx.db.get(id);
  if (!plan || plan.userId !== p.userId) throw new Error("That plan isn't yours.");
  return plan;
}

/**
 * Records what was really done. `money` is the full amount paid or received,
 * fees included, and `units` what arrived or left. "fix" sets the true cash
 * and units instead.
 */
export const record = mutation({
  args: {
    id: v.id("dcaPlans"),
    kind: v.union(v.literal("buy"), v.literal("sell"), v.literal("skip"), v.literal("fix"), v.literal("split")),
    money: v.number(),
    units: v.number(),
  },
  handler: async (ctx, { id, kind, money, units }) => {
    const plan = await own(ctx, id);
    amount(money, "The amount"); amount(units, "The number of units");
    if (kind === "buy" && !(money > 0 && units > 0)) throw new Error("Enter what you paid and how much you got.");
    if (kind === "sell") {
      if (!(units > 0)) throw new Error("Enter how much you sold.");
      const s = replay(plan, (await entriesOf(ctx, id)) as Entry[], Date.now());
      if (units > s.units * 1.000001) throw new Error(`This plan holds ${s.units}. If you own more, correct your balances first.`);
    }
    const c = await cycleRow(ctx, plan.key);
    if (kind === "split") {
      if (!(units > 0) || units > 1000) throw new Error("Enter how many shares you own now.");
      // The price is on the new scale from here.
      await ctx.db.patch(id, { split: undefined, anchor: { t: c?.asOf ?? plan.anchor.t, price: c?.price ?? plan.anchor.price } });
      if (units === 1) return; // "it didn't split"
    }
    if (kind === "fix" && plan.split) {
      const s = replay(plan, (await entriesOf(ctx, id)) as Entry[], Date.now());
      if (units !== s.units) throw new Error("First answer whether it split, then correct your balances.");
    }
    await ctx.db.insert("dcaEntries", { planId: id, kind, price: kind === "fix" ? c?.price : undefined, at: Date.now(), money: kind === "skip" ? 0 : money, units: kind === "skip" ? 0 : units });
  },
});

/** Removes the newest record. */
export const undo = mutation({
  args: { id: v.id("dcaPlans") },
  handler: async (ctx, { id }) => {
    await own(ctx, id);
    const last = await ctx.db.query("dcaEntries").withIndex("by_plan_at", (q) => q.eq("planId", id)).order("desc").first();
    if (!last) return;
    await ctx.db.delete(last._id);
    // Prices are already on the new scale, so the question is open again.
    if (last.kind === "split") await ctx.db.patch(id, { split: last.units });
  },
});

export const remove = mutation({
  args: { id: v.id("dcaPlans") },
  handler: async (ctx, { id }) => {
    await own(ctx, id);
    for (const e of await entriesOf(ctx, id)) await ctx.db.delete(e._id);
    await ctx.db.delete(id);
  },
});

export const anchors = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("dcaPlans").collect()).filter((p) => p.market !== "crypto" && !p.split).map((p) => ({ id: p._id, key: p.key, ...p.anchor })),
});

export const foundSplits = internalMutation({
  args: { splits: v.array(v.object({ id: v.id("dcaPlans"), factor: v.number() })) },
  handler: async (ctx, { splits }) => {
    for (const x of splits) if (await ctx.db.get(x.id)) await ctx.db.patch(x.id, { split: x.factor });
  },
});

const money = (x: number, c: string) => `${c} ${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const list = (lines: string[]) => [...lines.slice(0, 8), ...(lines.length > 8 ? [`and ${lines.length - 8} more`] : [])].join("\n");

/**
 * Every morning at 08:00 in Nairobi: one short message for each market a person
 * follows, and what is still to do in their plan. The tested plan acts once a
 * week, so a plan's order is listed until it is recorded and never adds up daily;
 * "nothing to do" is only said on Mondays.
 */
export const remind = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const week = weekOf(now);
    const monday = new Date(now + 3 * 3_600_000).getUTCDay() === 1; // in Nairobi
    const byUser = new Map<Id<"users">, { rank: number; text: string }[]>();
    for (let plan of await ctx.db.query("dcaPlans").collect()) {
      const c = await cycleRow(ctx, plan.key);
      if (c?.price && !plan.prices.some((x) => x.week === week)) {
        const prices = [...plan.prices, { week, price: c.price }];
        // While a jump is unexplained there is no phase; keep the old price to compare with.
        const anchor = plan.split || !c.asOf || !c.phase ? plan.anchor : { t: c.asOf, price: c.price };
        await ctx.db.patch(plan._id, { prices, anchor });
        plan = { ...plan, prices, anchor };
      }
      const { order: o, recorded, l } = await standing(ctx, plan, now);
      const lines = byUser.get(plan.userId) ?? [];
      byUser.set(plan.userId, lines);
      if (recorded.length) continue;
      const name = plan.symbol.replace("USDT", "");
      // Sales first: a long list is cut short.
      const rank = o?.all ? 0 : plan.split ? 1 : o && o.sell > 0 ? 2 : o && o.buy > 0 ? 3 : 4;
      lines.push({ rank, text:
        (plan.split ? `${name}: it may have split. Open the app and confirm what you own`
          : !o ? `${name}: no signal, keep the cash`
          : o.all ? `${name}: sell everything, about ${money(o.sell, plan.currency)}`
            : o.sell > 0 ? `${name}: sell ${money(o.sell, plan.currency)}`
              : o.buy > 0 ? `${name}: buy ${money(o.buy, plan.currency)}` : `${name}: buy nothing, keep the cash`) + (l.warning && !plan.split ? " (some data is missing, check the app)" : ""),
      });
    }
    // What each market says today, and what changed since the last morning.
    const markets: { market: "nse" | "us" | "crypto"; title: string; body: string }[] = [];
    const words = { BUY: "Now buy", SELL: "Now sell", AVOID: "Now stay out" } as Record<string, string>;
    for (const market of ["nse", "us", "crypto"] as const) {
      const changed: Record<string, string[]> = {};
      const count: Record<string, number> = {};
      const phases = new Map<string, string>();
      let asOf = 0;
      for (const r of await ctx.db.query("cycle").withIndex("by_market", (q) => q.eq("market", market)).collect()) {
        const l = live(r, now);
        if (!l.phase) continue;
        const action = PHASES[l.phase].action;
        count[action] = (count[action] ?? 0) + 1;
        phases.set(r.symbol, PHASES[l.phase].name);
        asOf = Math.max(asOf, r.asOf ?? 0);
        if (r.monday && r.monday !== action) (changed[action] ??= []).push(r.symbol.replace("USDT", ""));
        if (r.monday !== action) await ctx.db.patch(r._id, { monday: action });
      }
      const lines = Object.entries(changed).map(([a, x]) => `${words[a] ?? a}: ${x.slice(0, 12).join(", ")}${x.length > 12 ? ` and ${x.length - 12} more` : ""}`);
      if (!phases.size) lines.push("No signals this morning: prices are out of date.");
      else {
        if (!lines.length) lines.push("No changes since the last update.");
        if (market === "crypto") lines.push(...COINS.map((c) => `${c.name}: ${phases.get(c.symbol) ?? "no signal"}`));
        else lines.push(`${count.BUY ?? 0} to buy, ${count.SELL ?? 0} to sell, ${count.AVOID ?? 0} to stay out of. Prices to ${new Date(asOf).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}.`);
      }
      markets.push({ market, title: { nse: "NSE Kenya today", us: "US stocks today", crypto: "Crypto today" }[market], body: lines.join("\n") });
    }
    const prefs = await ctx.db.query("alertPrefs").collect();
    let sent = 0;
    for (const prof of await ctx.db.query("profiles").collect()) {
      const lines = byUser.get(prof.userId);
      const pr = prefs.find((r) => r.userId === prof.userId) ?? DEFAULT_PREFS;
      for (const m of markets) {
        if (pr.newSignals && pr.markets.includes(m.market)) sent += await deliverTo(ctx, prof.userId, { kind: "signal", tone: "neutral", ...m });
      }
      // Someone keeping a plan asked for this, whatever markets they follow.
      const todo = lines?.filter((x) => monday || x.rank < 4) ?? [];
      if (todo.length) sent += await deliverTo(ctx, prof.userId, { kind: "signal", market: "crypto", tone: "neutral", title: monday ? "Your DCA plan this week" : "Still to do in your DCA plan this week", plan: true, body: list(todo.sort((a, b) => a.rank - b.rank).map((x) => x.text)) });
    }
    return sent;
  },
});
