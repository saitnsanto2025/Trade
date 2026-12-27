import { getAuthUserId } from "@convex-dev/auth/server";
import type { GenericMutationCtx } from "convex/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const DEFAULT_SUPERADMIN = "ephraimlichuma.w@gmail.com";

export function superadminEmail(): string {
  return (process.env.SUPERADMIN_EMAIL ?? DEFAULT_SUPERADMIN).trim().toLowerCase();
}

/**
 * Creates the access profile for a new account.
 *
 * The super admin email becomes super admin only while no super admin exists,
 * and Convex Auth allows one account per email, so once the owner has signed
 * up nobody else can register that address. Everyone else is pending until an
 * admin approves them, unless an admin invited their email beforehand.
 */
export async function ensureProfile(
  ctx: GenericMutationCtx<DataModel>,
  userId: Id<"users">,
  info: { email: string; name?: string },
) {
  const existing = await ctx.db
    .query("profiles")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  if (existing) return existing._id;

  const email = info.email.trim().toLowerCase();
  const now = Date.now();

  if (email === superadminEmail()) {
    const supers = await ctx.db
      .query("profiles")
      .filter((q) => q.eq(q.field("role"), "superadmin"))
      .first();
    if (!supers) {
      return await ctx.db.insert("profiles", {
        userId,
        email,
        name: info.name,
        role: "superadmin",
        status: "approved",
        createdAt: now,
        decidedBy: "system",
        decidedAt: now,
      });
    }
  }

  const invite = await ctx.db
    .query("invites")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  if (invite) {
    await ctx.db.delete(invite._id);
    return await ctx.db.insert("profiles", {
      userId,
      email,
      name: info.name,
      role: invite.role === "superadmin" ? "admin" : invite.role,
      status: "approved",
      createdAt: now,
      decidedBy: invite.invitedBy,
      decidedAt: now,
    });
  }

  return await ctx.db.insert("profiles", {
    userId,
    email,
    name: info.name,
    role: "trader",
    status: "pending",
    createdAt: now,
  });
}

export async function currentProfile(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"profiles"> | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  return await ctx.db
    .query("profiles")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

/** Returns the profile if the caller is approved, otherwise null. */
export async function approvedProfile(ctx: QueryCtx | MutationCtx) {
  const p = await currentProfile(ctx);
  return p && p.status === "approved" ? p : null;
}

export async function requireApproved(ctx: QueryCtx | MutationCtx) {
  const p = await approvedProfile(ctx);
  if (!p) throw new Error("Your account is waiting for approval.");
  return p;
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const p = await requireApproved(ctx);
  if (p.role !== "admin" && p.role !== "superadmin") {
    throw new Error("Only admins can manage access.");
  }
  return p;
}

export async function requireSuperadmin(ctx: QueryCtx | MutationCtx) {
  const p = await requireApproved(ctx);
  if (p.role !== "superadmin") throw new Error("Only the super admin can open this.");
  return p;
}
