import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { approvedProfile, requireApproved } from "./lib/access";
import { market } from "./schema";

type Market = Doc<"signals">["market"];
const ALL_MARKETS: Market[] = ["deriv", "us", "nse", "crypto"];
const MARKET_NAME: Record<Market, string> = { deriv: "Deriv", us: "US stocks", nse: "NSE Kenya", crypto: "Crypto" };

/** Used when someone hasn't saved alert settings yet: everything, in the app. */
export const DEFAULT_PREFS = {
  markets: ALL_MARKETS,
  newSignals: true,
  outcomes: true,
  validation: true,
  minConfidence: 0,
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const prefs = query({
  args: {},
  handler: async (ctx) => {
    const p = await approvedProfile(ctx);
    if (!p) return null;
    const row = await ctx.db
      .query("alertPrefs")
      .withIndex("by_userId", (q) => q.eq("userId", p.userId))
      .unique();
    const devices = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_userId", (q) => q.eq("userId", p.userId))
      .collect();
    return {
      markets: row?.markets ?? DEFAULT_PREFS.markets,
      newSignals: row?.newSignals ?? DEFAULT_PREFS.newSignals,
      outcomes: row?.outcomes ?? DEFAULT_PREFS.outcomes,
      validation: row?.validation ?? DEFAULT_PREFS.validation,
      minConfidence: row?.minConfidence ?? DEFAULT_PREFS.minConfidence,
      pushDevices: devices.map((d) => d.endpoint),
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    };
  },
});

export const savePrefs = mutation({
  args: {
    markets: v.array(market),
    newSignals: v.boolean(),
    outcomes: v.boolean(),
    validation: v.boolean(),
    minConfidence: v.number(),
  },
  handler: async (ctx, args) => {
    const p = await requireApproved(ctx);
    const doc = {
      ...args,
      markets: ALL_MARKETS.filter((m) => args.markets.includes(m)),
      minConfidence: Math.max(0, Math.min(100, args.minConfidence)),
    };
    const row = await ctx.db
      .query("alertPrefs")
      .withIndex("by_userId", (q) => q.eq("userId", p.userId))
      .unique();
    if (row) await ctx.db.patch(row._id, doc);
    else await ctx.db.insert("alertPrefs", { userId: p.userId, ...doc });
  },
});

export const subscribePush = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string(), userAgent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const p = await requireApproved(ctx);
    if (!args.endpoint.startsWith("https://")) throw new Error("That isn't a valid push address.");
    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .unique();
    if (existing) await ctx.db.patch(existing._id, { ...args, userId: p.userId });
    else await ctx.db.insert("pushSubscriptions", { ...args, userId: p.userId, createdAt: Date.now() });
  },
});

export const unsubscribePush = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const p = await requireApproved(ctx);
    const row = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .unique();
    if (row && row.userId === p.userId) await ctx.db.delete(row._id);
  },
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

export const inbox = query({
  args: {},
  handler: async (ctx) => {
    const p = await approvedProfile(ctx);
    if (!p) return null;
    const items = await ctx.db
      .query("notifications")
      .withIndex("by_user_created", (q) => q.eq("userId", p.userId))
      .order("desc")
      .take(40);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", p.userId).eq("read", false))
      .take(100);
    return {
      unread: unread.length,
      items: items.map((n) => ({
        id: n._id,
        kind: n.kind,
        market: n.market,
        tone: n.tone,
        title: n.title,
        body: n.body,
        signalId: n.signalId ?? null,
        read: n.read,
        createdAt: n.createdAt,
      })),
    };
  },
});

export const markRead = mutation({
  args: { id: v.optional(v.id("notifications")) },
  handler: async (ctx, { id }) => {
    const p = await requireApproved(ctx);
    if (id) {
      const n = await ctx.db.get(id);
      if (n && n.userId === p.userId && !n.read) await ctx.db.patch(id, { read: true });
      return;
    }
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", p.userId).eq("read", false))
      .take(500);
    for (const n of unread) await ctx.db.patch(n._id, { read: true });
  },
});

// ---------------------------------------------------------------------------
// Fan-out (called from ingest)
// ---------------------------------------------------------------------------

type Event = {
  kind: "signal" | "outcome" | "validation";
  market: Market;
  tone: "buy" | "sell" | "neutral";
  title: string;
  body: string;
  signalId?: Id<"signals">;
  confidence?: number;
};

/** Delivers events to every approved user who follows that market and kind. */
export async function deliver(ctx: MutationCtx, events: Event[]) {
  if (!events.length) return 0;
  const profiles = (await ctx.db.query("profiles").collect()).filter((p) => p.status === "approved");
  const prefRows = await ctx.db.query("alertPrefs").collect();
  const now = Date.now();
  const pushes: { userId: Id<"users">; title: string; body: string; url: string; tag: string }[] = [];
  let delivered = 0;

  for (const prof of profiles) {
    const pr = prefRows.find((r) => r.userId === prof.userId) ?? DEFAULT_PREFS;
    for (const e of events) {
      if (!pr.markets.includes(e.market)) continue;
      if (e.kind === "signal" && (!pr.newSignals || (e.confidence ?? 100) < pr.minConfidence)) continue;
      if (e.kind === "outcome" && !pr.outcomes) continue;
      if (e.kind === "validation" && !pr.validation) continue;
      await ctx.db.insert("notifications", {
        userId: prof.userId,
        kind: e.kind,
        market: e.market,
        tone: e.tone,
        title: e.title,
        body: e.body,
        signalId: e.signalId,
        read: false,
        createdAt: now,
      });
      delivered++;
      const url = `/?market=${e.market}${e.signalId ? `&signal=${e.signalId}` : ""}`;
      pushes.push({ userId: prof.userId, title: e.title, body: e.body, url, tag: e.signalId ?? `${e.kind}-${e.market}` });
    }
  }
  if (pushes.length && process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    await ctx.scheduler.runAfter(0, internal.push.send, { messages: pushes });
  }
  return delivered;
}

function price(n: number | undefined) {
  if (n === undefined) return "—";
  const d = Math.abs(n) >= 10 ? 2 : Math.abs(n) >= 1 ? 3 : 5;
  return n.toFixed(d);
}

const ACTION_WORD: Record<string, string> = { BUY: "Buy", SELL: "Sell", EXIT: "Sell to exit" };

/** Builds notification events for newly created signals in one batch. */
export function signalEvents(created: Doc<"signals">[], validated: Set<Market>): Event[] {
  const actionable = created.filter((s) => s.action in ACTION_WORD);
  const out: Event[] = [];
  for (const m of ALL_MARKETS) {
    const list = actionable.filter((s) => s.market === m);
    if (!list.length) continue;
    const paper = validated.has(m) ? "" : " Paper trade: this market hasn't passed validation yet.";
    if (list.length > 3) {
      const buys = list.filter((s) => s.side === "buy").length;
      const sells = list.length - buys;
      out.push({
        kind: "signal",
        market: m,
        tone: buys >= sells ? "buy" : "sell",
        title: `${list.length} new ${MARKET_NAME[m]} signals`,
        body: `${buys} to buy, ${sells} to sell or exit.${paper}`,
        confidence: Math.max(...list.map((s) => s.confidence)),
      });
      continue;
    }
    for (const s of list) {
      const levels =
        s.stop !== undefined
          ? `Entry ${price(s.entry)}, stop ${price(s.stop)}, target ${price(s.target1)}.`
          : `At ${price(s.entry)}.`;
      out.push({
        kind: "signal",
        market: m,
        tone: s.side === "sell" ? "sell" : "buy",
        title: `${ACTION_WORD[s.action]} ${s.symbol}, ${MARKET_NAME[m]}`,
        body: `${levels} Confidence ${Math.round(s.confidence)}. Hold ${s.holdLabel.toLowerCase()}.${paper}`,
        signalId: s._id,
        confidence: s.confidence,
      });
    }
  }
  return out;
}

export function outcomeEvent(s: Doc<"signals">, status: string, r: number | undefined): Event | null {
  if (status !== "won" && status !== "lost") return null;
  const rText = r === undefined ? "" : ` ${r >= 0 ? "+" : ""}${r.toFixed(2)}R.`;
  return {
    kind: "outcome",
    market: s.market,
    tone: status === "won" ? "buy" : "sell",
    title: `${s.symbol} ${s.side === "sell" ? "sell" : "buy"} ${status === "won" ? "closed in profit" : "closed at a loss"}`,
    body: `${MARKET_NAME[s.market]}, ${s.strategy}.${rText}`,
    signalId: s._id,
  };
}

export function validationEvent(m: Market, decision: string): Event | null {
  if (decision === "pass") {
    return {
      kind: "validation",
      market: m,
      tone: "buy",
      title: `${MARKET_NAME[m]} passed validation`,
      body: "Its signals are no longer marked as paper trades.",
    };
  }
  if (decision === "fail") {
    return {
      kind: "validation",
      market: m,
      tone: "sell",
      title: `${MARKET_NAME[m]} failed validation`,
      body: "Its signals didn't hold up on unseen data. Don't trade them.",
    };
  }
  return null;
}

/** Removes notifications older than 60 days. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 60 * 86_400_000;
    const old = await ctx.db
      .query("notifications")
      .filter((q) => q.lt(q.field("createdAt"), cutoff))
      .take(2000);
    for (const n of old) await ctx.db.delete(n._id);
    return old.length;
  },
});
