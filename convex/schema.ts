import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";

export const market = v.union(
  v.literal("deriv"),
  v.literal("us"),
  v.literal("nse"),
  v.literal("crypto"),
);

export const horizon = v.union(
  v.literal("4h"),
  v.literal("1d"),
  v.literal("1w"),
  v.literal("1m"),
  v.literal("1y"),
);

export const interval = v.union(v.literal("5m"), v.literal("1h"), v.literal("1d"));

export const side = v.union(v.literal("buy"), v.literal("sell"), v.literal("neutral"));

export const signalStatus = v.union(
  v.literal("active"),
  v.literal("won"),
  v.literal("lost"),
  v.literal("expired"),
  v.literal("closed"),
);

export const role = v.union(
  v.literal("superadmin"),
  v.literal("admin"),
  v.literal("trader"),
);

export const accessStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("revoked"),
);

export const analytics = v.object({
  reasons: v.optional(v.array(v.string())),
  rsi: v.optional(v.number()),
  trend: v.optional(v.string()),
  atrPct: v.optional(v.number()),
  regime: v.optional(v.string()),
  rank: v.optional(v.number()),
  rankOf: v.optional(v.number()),
  score: v.optional(v.number()),
  expectedUpsidePct: v.optional(v.number()),
  expectedDrawdownPct: v.optional(v.number()),
  phase: v.optional(v.string()), // DCA cycle phase
  plan: v.optional(v.string()), // what to do each week
});

export const track = v.object({
  name: v.string(),
  current: v.number(),
  required: v.number(),
  unit: v.string(),
  note: v.optional(v.string()),
});

export default defineSchema({
  ...authTables,

  // Who may use the platform. One row per signed-up user.
  profiles: defineTable({
    userId: v.id("users"),
    email: v.string(),
    name: v.optional(v.string()),
    role,
    status: accessStatus,
    createdAt: v.number(),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
  })
    .index("by_userId", ["userId"])
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  // Emails an admin approved before the person signed up.
  invites: defineTable({
    email: v.string(),
    role,
    invitedBy: v.string(),
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  // Each trader's capital and risk rules, used to size every trade.
  settings: defineTable({
    userId: v.id("users"),
    capitalUsd: v.number(),
    capitalKes: v.number(),
    riskPct: v.number(),
    maxPositionPct: v.number(),
    derivMultiplier: v.number(),
    defaultMarket: v.string(),
    defaultTimeframe: v.string(),
  }).index("by_userId", ["userId"]),

  instruments: defineTable({
    key: v.string(), // "<market>:<symbol>"
    market,
    symbol: v.string(),
    name: v.string(),
    currency: v.string(),
    lastPrice: v.optional(v.number()),
    lastTime: v.optional(v.number()),
    prevClose: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_market", ["market"]),

  candles: defineTable({
    instrumentKey: v.string(),
    interval,
    t: v.number(), // bucket open time, ms
    o: v.number(),
    h: v.number(),
    l: v.number(),
    c: v.number(),
    v: v.optional(v.number()),
    firstT: v.optional(v.number()), // earliest source candle in a rollup
    lastT: v.optional(v.number()), // latest source candle in a rollup
  }).index("by_inst_interval_t", ["instrumentKey", "interval", "t"]),

  signals: defineTable({
    externalId: v.string(),
    source: v.union(v.literal("mt5"), v.literal("stock-ai"), v.literal("cycle")),
    instrumentKey: v.string(),
    market,
    symbol: v.string(),
    side,
    action: v.string(), // BUY, SELL, EXIT, HOLD, AVOID, WAIT
    strategy: v.string(),
    entry: v.number(),
    stop: v.optional(v.number()),
    target1: v.optional(v.number()),
    target2: v.optional(v.number()),
    confidence: v.number(), // 0-100
    confidenceNote: v.optional(v.string()),
    horizon,
    holdLabel: v.string(),
    validFrom: v.number(),
    validUntil: v.number(),
    currency: v.string(),
    analytics,
    status: signalStatus,
    outcomePrice: v.optional(v.number()),
    outcomeR: v.optional(v.number()),
    closedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_externalId", ["externalId"])
    .index("by_status_market", ["status", "market"])
    .index("by_instrument", ["instrumentKey", "createdAt"])
    .index("by_market_closed", ["market", "closedAt"]),

  // Latest DCA cycle reading for each coin and stock.
  cycle: defineTable({
    key: v.string(), // "<market>:<symbol>"
    market: v.union(v.literal("us"), v.literal("nse"), v.literal("crypto")),
    symbol: v.string(),
    name: v.string(),
    currency: v.string(),
    phase: v.optional(v.string()),
    score: v.optional(v.number()),
    up: v.optional(v.boolean()),
    since: v.number(),
    price: v.optional(v.number()),
    asOf: v.optional(v.number()),
    problem: v.optional(v.string()),
    indicators: v.array(v.object({ key: v.string(), value: v.optional(v.number()), rank: v.optional(v.number()) })),
    sources: v.array(v.string()),
    startedAt: v.number(), // when live tracking began
    live: v.optional(v.object({ weeks: v.number(), plan: v.number(), plain: v.number() })),
    cutSince: v.optional(v.number()), // the trend broke then, with no buy phase since: anything held should be sold
    monday: v.optional(v.string()), // the action at the last morning message (daily; it was weekly when named)
    note: v.optional(v.string()), // something the reader should know about this reading
    rules: v.optional(v.number()), // engine version that produced this row
    test: v.optional(v.object({ from: v.number(), plan: v.number(), weekly: v.number(), mix: v.number(), planDrop: v.number(), weeklyDrop: v.number() })), // stocks: backtest on stored prices
    history: v.optional(v.array(v.object({ t: v.number(), c: v.number(), p: v.string() }))), // coins: last year, by day
    ratios: v.optional(v.object({ days: v.number(), sharpe: v.number(), sortino: v.number(), omega: v.number(), omegaTrim: v.number() })), // coins: return for risk
    votes: v.optional(v.array(v.number())), // coins: five trend votes, +1, -1 or 0, in the order of lib/cycle/trend.ts
    peak: v.optional(v.object({ price: v.number(), t: v.number() })), // coins: highest daily close
    turnover: v.optional(v.number()), // stocks: value traded on a typical day
    moves: v.optional(v.array(v.object({ t: v.number(), p: v.string() }))), // the phase a year ago, then each change since
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_market", ["market"]),

  // Latest Fear & Greed Index. One row; shown for information, never used in a signal.
  mood: defineTable({ value: v.number(), label: v.string(), t: v.number() }),

  // Each trader's own readings of indicators that have no free data feed.
  cycleReadings: defineTable({
    userId: v.id("users"),
    key: v.string(),
    label: v.string(),
    at: v.number(),
  }).index("by_user_key", ["userId", "key"]),

  // Each trader's own weekly DCA plans, and what they recorded each week.
  dcaPlans: defineTable({
    userId: v.id("users"),
    key: v.string(),
    market: v.union(v.literal("us"), v.literal("nse"), v.literal("crypto")),
    symbol: v.string(),
    name: v.string(),
    currency: v.string(),
    startWeek: v.number(), // Monday 00:00 UTC, ms
    startCash: v.number(),
    startUnits: v.number(),
    startPrice: v.number(),
    rates: v.array(v.object({ week: v.number(), weekly: v.number() })), // weekly saving, from each week on
    prices: v.array(v.object({ week: v.number(), price: v.number() })), // price each Monday
    anchor: v.object({ t: v.number(), price: v.number() }), // a close as it was then; if it is later restated, the share split
    split: v.optional(v.number()), // new shares per old one, waiting for the owner to confirm
  }).index("by_user_key", ["userId", "key"]),

  dcaEntries: defineTable({
    planId: v.id("dcaPlans"),
    kind: v.union(v.literal("buy"), v.literal("sell"), v.literal("skip"), v.literal("fix"), v.literal("split")),
    at: v.number(),
    money: v.number(),
    units: v.number(),
    price: v.optional(v.number()),
  }).index("by_plan_at", ["planId", "at"]),

  // What each user wants to be alerted about.
  alertPrefs: defineTable({
    userId: v.id("users"),
    markets: v.array(market),
    newSignals: v.boolean(),
    outcomes: v.boolean(),
    validation: v.boolean(),
    minConfidence: v.number(),
  }).index("by_userId", ["userId"]),

  // In-app notifications (also sent as push when the user turned that on).
  notifications: defineTable({
    userId: v.id("users"),
    kind: v.union(v.literal("signal"), v.literal("outcome"), v.literal("validation")),
    market,
    tone: v.union(v.literal("buy"), v.literal("sell"), v.literal("neutral")),
    title: v.string(),
    body: v.string(),
    signalId: v.optional(v.id("signals")),
    plan: v.optional(v.boolean()), // opens My plan when tapped
    brief: v.optional(v.boolean()), // the super admin's morning brief: opens the Money adviser
    read: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_user_read", ["userId", "read"]),

  // Browser push subscriptions, one per device.
  pushSubscriptions: defineTable({
    userId: v.id("users"),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    userAgent: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_endpoint", ["endpoint"]),

  // Super admin only: the company's latest monthly totals (one row), and the talk with the money adviser.
  companyBooks: defineTable({
    business: v.string(),
    etims: v.boolean(),
    asOf: v.number(),
    outstanding: v.number(),
    months: v.array(v.object({
      month: v.string(),
      received: v.number(),
      invoiced: v.number(),
      vat: v.number(),
      spent: v.array(v.object({ category: v.string(), amount: v.number() })),
    })),
  }),

  // The super admin's morning brief, one per day.
  briefs: defineTable({
    day: v.string(), // in Nairobi, YYYY-MM-DD
    news: v.array(v.object({ what: v.string(), why: v.string(), source: v.string(), url: v.string(), at: v.number() })),
    ideas: v.array(v.object({ title: v.string(), how: v.string(), first: v.string(), risk: v.string() })),
    words: v.optional(v.array(v.object({ term: v.string(), topic: v.string(), meaning: v.string(), how: v.string(), example: v.string() }))),
    complete: v.boolean(), // false when the AI couldn't write it and these are only headlines
    sentAt: v.optional(v.number()),
  }).index("by_day", ["day"]),

  // Money words the morning brief has added to the ones in lib/words.ts.
  words: defineTable({
    key: v.string(), // the term simplified, so one word is never added twice
    day: v.string(),
    term: v.string(),
    topic: v.string(),
    meaning: v.string(),
    how: v.string(),
    example: v.string(),
  }).index("by_key", ["key"]).index("by_day", ["day"]),

  // One row: every currency's rate for one US dollar (convex/fx.ts).
  fxRates: defineTable({
    rates: v.array(v.object({ code: v.string(), rate: v.number(), date: v.string(), name: v.union(v.string(), v.null()), symbol: v.union(v.string(), v.null()), type: v.string() })),
    backup: v.boolean(), // from the second source, because the first didn't answer
    checkedAt: v.number(),
    changedAt: v.number(),
  }),

  adviserProfiles: defineTable({
    userId: v.id("users"),
    sharePct: v.number(), // how much of the company the super admin owns
  }).index("by_userId", ["userId"]),

  adviserMessages: defineTable({
    userId: v.id("users"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    text: v.string(),
    at: v.number(),
  }).index("by_user_at", ["userId", "at"]),

  // How far each market is from passing its validation test.
  readiness: defineTable({
    market,
    stage: v.string(),
    percent: v.number(),
    decision: v.union(
      v.literal("not_started"),
      v.literal("continue"),
      v.literal("pass"),
      v.literal("fail"),
    ),
    etaDate: v.optional(v.number()),
    criteria: v.string(),
    tracks: v.array(track),
    notes: v.array(v.string()),
    updatedAt: v.number(),
  }).index("by_market", ["market"]),
});
