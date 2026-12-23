import { v } from "convex/values";
import type { Phase } from "../lib/cycle/engine";
import { replay, weekOf, weekOrder } from "../lib/cycle/myplan";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { approvedProfile, requireApproved } from "./lib/access";
import { deliverTo } from "./notifications";

/* Each person's own weekly DCA plan. Records only: nothing here places a trade. */

const DAY = 86_400_000;
const MAX_PLANS = 40;
const STALE_DAYS = { crypto: 3, us: 7, nse: 7 } as const;

const amount = (x: number, name: string) => {
  if (!Number.isFinite(x) || x < 0 || x > 1e12) throw new Error(`${name} must be zero or more.`);
  return x;
};

async function entriesOf(ctx: QueryCtx, planId: Id<"dcaPlans">) {
  return await ctx.db.query("dcaEntries").withIndex("by_plan_week", (q) => q.eq("planId", planId)).collect();
}
const cycleRow = (ctx: QueryCtx, key: string) =>
  ctx.db.query("cycle").withIndex("by_key", (q) => q.eq("key", key)).unique();

/** The live signal, or why there isn't a usable one. Old prices never produce an order. */
function live(c: Doc<"cycle"> | null, now: number) {
  if (!c?.phase || !c.price || !c.asOf) return { phase: null, price: c?.price ?? null, problem: c?.problem ?? "No signal yet." };
  if (now - c.asOf > (STALE_DAYS[c.market] + 1) * DAY) return { phase: null, price: c.price, problem: "Prices are out of date, so there is no order this week." };
  return { phase: c.phase as Phase, price: c.price, problem: null };
}

export const mine = query({
  args: { now: v.number() }, // the caller's clock, rounded, so the result stays cacheable
  handler: async (ctx, { now }) => {
    const p = await approvedProfile(ctx);
    if (!p) return null;
    const week = weekOf(now);
    const plans = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId)).collect();
    const out = [];
    for (const plan of plans) {
      const entries = await entriesOf(ctx, plan._id);
      const c = await cycleRow(ctx, plan.key);
      const l = live(c, now);
      const s = replay({ cash: plan.startCash, units: plan.startUnits, price: plan.startPrice }, entries);
      const done = entries.find((e) => e.week === week);
      out.push({
        id: plan._id, key: plan.key, market: plan.market, symbol: plan.symbol, name: plan.name, currency: plan.currency,
        weekly: plan.weekly, phase: l.phase, price: l.price, problem: l.problem, ...s,
        order: l.phase && l.price && !done ? weekOrder(l.phase, s, plan.weekly, l.price) : null,
        done: done ? { bought: done.bought, sold: done.sold } : null,
        entries: entries.slice(-12).reverse().map((e) => ({ id: e._id, week: e.week, saved: e.saved, bought: e.bought, sold: e.sold, price: e.price, fee: e.fee })),
        weeks: entries.length,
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
      out.push(...rows.filter((r) => r.price).map((r) => ({ key: r.key, market: m, symbol: r.symbol, name: r.name, currency: r.currency })));
    }
    return out;
  },
});

export const save = mutation({
  args: { key: v.string(), weekly: v.number(), startCash: v.optional(v.number()), startUnits: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const p = await requireApproved(ctx);
    amount(a.weekly, "The weekly amount");
    const old = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId).eq("key", a.key)).unique();
    if (old) {
      await ctx.db.patch(old._id, { weekly: a.weekly });
      return old._id;
    }
    const all = await ctx.db.query("dcaPlans").withIndex("by_user_key", (q) => q.eq("userId", p.userId)).collect();
    if (all.length >= MAX_PLANS) throw new Error(`You can follow up to ${MAX_PLANS} plans.`);
    const c = await cycleRow(ctx, a.key);
    if (!c?.price) throw new Error("There is no price for that yet.");
    return await ctx.db.insert("dcaPlans", {
      userId: p.userId, key: c.key, market: c.market, symbol: c.symbol, name: c.name, currency: c.currency,
      weekly: a.weekly, startCash: amount(a.startCash ?? 0, "Cash"), startUnits: amount(a.startUnits ?? 0, "What you own"),
      startPrice: c.price, createdAt: Date.now(),
    });
  },
});

async function own(ctx: MutationCtx, id: Id<"dcaPlans">) {
  const p = await requireApproved(ctx);
  const plan = await ctx.db.get(id);
  if (!plan || plan.userId !== p.userId) throw new Error("That plan isn't yours.");
  return plan;
}

/** Records what was really done this week. Zero bought and sold means "saved it". */
export const record = mutation({
  args: { id: v.id("dcaPlans"), saved: v.number(), bought: v.number(), sold: v.number(), price: v.number(), fee: v.number() },
  handler: async (ctx, { id, ...e }) => {
    const plan = await own(ctx, id);
    amount(e.saved, "The saving"); amount(e.bought, "The amount bought"); amount(e.sold, "The amount sold"); amount(e.fee, "The fee");
    if (!(e.price > 0) || !Number.isFinite(e.price)) throw new Error("Enter the price you got.");
    const week = weekOf(Date.now());
    const entries = await entriesOf(ctx, id);
    if (entries.some((x) => x.week === week)) throw new Error("This week is already recorded. Undo it first to change it.");
    const s = replay({ cash: plan.startCash, units: plan.startUnits, price: plan.startPrice }, entries);
    if (e.bought + e.fee > s.cash + e.saved + e.sold + 0.01) throw new Error("That is more than this plan's cash.");
    if (e.sold > s.units * e.price * 1.0001 + 0.01) throw new Error("That is more than you own.");
    await ctx.db.insert("dcaEntries", { planId: id, week, ...e });
  },
});

/** Removes the newest record. */
export const undo = mutation({
  args: { id: v.id("dcaPlans") },
  handler: async (ctx, { id }) => {
    await own(ctx, id);
    const last = await ctx.db.query("dcaEntries").withIndex("by_plan_week", (q) => q.eq("planId", id)).order("desc").first();
    if (last) await ctx.db.delete(last._id);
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

const money = (x: number, c: string) => `${c} ${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Monday reminder: one message per person with this week's amounts. */
export const remind = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const week = weekOf(now);
    const byUser = new Map<Id<"users">, Doc<"dcaPlans">[]>();
    for (const p of await ctx.db.query("dcaPlans").collect()) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
    let sent = 0;
    for (const [userId, plans] of byUser) {
      const lines: string[] = [];
      for (const plan of plans) {
        const entries = await entriesOf(ctx, plan._id);
        if (entries.some((e) => e.week === week)) continue;
        const l = live(await cycleRow(ctx, plan.key), now);
        const name = plan.symbol.replace("USDT", "");
        if (!l.phase || !l.price) { lines.push(`${name}: no signal, keep the cash`); continue; }
        const s = replay({ cash: plan.startCash, units: plan.startUnits, price: plan.startPrice }, entries);
        const o = weekOrder(l.phase, s, plan.weekly, l.price);
        lines.push(o.sell > 0 ? `${name}: sell ${money(o.sell, plan.currency)}` : o.buy > 0 ? `${name}: buy ${money(o.buy, plan.currency)}` : `${name}: buy nothing, keep the cash`);
      }
      if (!lines.length) continue;
      const shown = lines.slice(0, 8);
      if (lines.length > 8) shown.push(`and ${lines.length - 8} more`);
      sent += await deliverTo(ctx, userId, {
        kind: "signal", market: plans[0].market, tone: "neutral", title: "Your DCA plan this week", body: shown.join("\n"),
      });
    }
    return sent;
  },
});
