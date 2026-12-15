import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { currentProfile, requireAdmin, requireApproved } from "./lib/access";
import { role } from "./schema";

export const DEFAULT_SETTINGS = {
  capitalUsd: 1000,
  capitalKes: 100000,
  riskPct: 1,
  maxPositionPct: 20,
  derivMultiplier: 1,
  defaultMarket: "all",
  defaultTimeframe: "1m",
};

/** The signed-in user's access profile and trading settings. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const profile = await currentProfile(ctx);
    if (!profile) return null;
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_userId", (q) => q.eq("userId", profile.userId))
      .unique();
    return {
      email: profile.email,
      name: profile.name ?? null,
      role: profile.role,
      status: profile.status,
      settings: settings
        ? {
            capitalUsd: settings.capitalUsd,
            capitalKes: settings.capitalKes,
            riskPct: settings.riskPct,
            maxPositionPct: settings.maxPositionPct,
            derivMultiplier: settings.derivMultiplier,
            defaultMarket: settings.defaultMarket,
            defaultTimeframe: settings.defaultTimeframe,
          }
        : DEFAULT_SETTINGS,
    };
  },
});

export const saveSettings = mutation({
  args: {
    capitalUsd: v.number(),
    capitalKes: v.number(),
    riskPct: v.number(),
    maxPositionPct: v.number(),
    derivMultiplier: v.number(),
    defaultMarket: v.string(),
    defaultTimeframe: v.string(),
  },
  handler: async (ctx, args) => {
    const p = await requireApproved(ctx);
    if (args.capitalUsd < 0 || args.capitalKes < 0) throw new Error("Capital can't be negative.");
    if (args.riskPct <= 0 || args.riskPct > 10) throw new Error("Risk per trade must be between 0.1% and 10%.");
    if (args.maxPositionPct <= 0 || args.maxPositionPct > 100) throw new Error("Max position must be between 1% and 100%.");
    if (args.derivMultiplier < 1 || args.derivMultiplier > 2000) throw new Error("Multiplier must be between 1 and 2000.");
    const existing = await ctx.db
      .query("settings")
      .withIndex("by_userId", (q) => q.eq("userId", p.userId))
      .unique();
    if (existing) await ctx.db.patch(existing._id, args);
    else await ctx.db.insert("settings", { userId: p.userId, ...args });
  },
});

function publicProfile(p: Doc<"profiles">) {
  return {
    id: p._id,
    email: p.email,
    name: p.name ?? null,
    role: p.role,
    status: p.status,
    createdAt: p.createdAt,
    decidedBy: p.decidedBy ?? null,
    decidedAt: p.decidedAt ?? null,
  };
}

export const listAccess = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const profiles = await ctx.db.query("profiles").collect();
    const invites = await ctx.db.query("invites").collect();
    const order = { pending: 0, approved: 1, revoked: 2 } as const;
    profiles.sort((a, b) => order[a.status] - order[b.status] || b.createdAt - a.createdAt);
    return {
      people: profiles.map(publicProfile),
      invites: invites.map((i) => ({
        id: i._id,
        email: i.email,
        role: i.role,
        invitedBy: i.invitedBy,
        createdAt: i.createdAt,
      })),
    };
  },
});

export const decide = mutation({
  args: {
    profileId: v.id("profiles"),
    status: v.union(v.literal("approved"), v.literal("revoked")),
  },
  handler: async (ctx, { profileId, status }) => {
    const me = await requireAdmin(ctx);
    const target = await ctx.db.get(profileId);
    if (!target) throw new Error("That person no longer exists.");
    if (target.role === "superadmin") throw new Error("The super admin's access can't be changed.");
    if (target.role === "admin" && me.role !== "superadmin") {
      throw new Error("Only the super admin can change an admin's access.");
    }
    if (target._id === me._id) throw new Error("You can't change your own access.");
    await ctx.db.patch(profileId, { status, decidedBy: me.email, decidedAt: Date.now() });
  },
});

export const setRole = mutation({
  args: { profileId: v.id("profiles"), role: v.union(v.literal("admin"), v.literal("trader")) },
  handler: async (ctx, args) => {
    const me = await requireAdmin(ctx);
    if (me.role !== "superadmin") throw new Error("Only the super admin can make or remove admins.");
    const target = await ctx.db.get(args.profileId);
    if (!target || target.role === "superadmin") throw new Error("That role can't be changed.");
    await ctx.db.patch(args.profileId, { role: args.role });
  },
});

export const invite = mutation({
  args: { email: v.string(), role },
  handler: async (ctx, args) => {
    const me = await requireAdmin(ctx);
    const email = args.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address.");
    if (args.role === "superadmin") throw new Error("There is only one super admin.");
    if (args.role === "admin" && me.role !== "superadmin") throw new Error("Only the super admin can invite admins.");

    const existingProfile = await ctx.db
      .query("profiles")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (existingProfile) {
      if (existingProfile.role === "superadmin") throw new Error("That's the super admin.");
      await ctx.db.patch(existingProfile._id, {
        status: "approved",
        role: args.role,
        decidedBy: me.email,
        decidedAt: Date.now(),
      });
      return "approved";
    }
    const existingInvite = await ctx.db
      .query("invites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (existingInvite) await ctx.db.patch(existingInvite._id, { role: args.role });
    else await ctx.db.insert("invites", { email, role: args.role, invitedBy: me.email, createdAt: Date.now() });
    return "invited";
  },
});

export const cancelInvite = mutation({
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { inviteId }) => {
    await requireAdmin(ctx);
    await ctx.db.delete(inviteId);
  },
});
