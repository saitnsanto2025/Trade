import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import { ensureProfile } from "./lib/access";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      profile(params) {
        const email = String(params.email ?? "").trim().toLowerCase();
        const name = String(params.name ?? "").trim();
        if (!email.includes("@")) {
          throw new Error("Enter a valid email address.");
        }
        const out: { email: string; name?: string } & Record<string, string> = { email };
        if (name) out.name = name;
        return out;
      },
      validatePasswordRequirements(password: string) {
        if (password.length < 10) {
          throw new Error("Use a password of at least 10 characters.");
        }
      },
    }),
  ],
  callbacks: {
    async afterUserCreatedOrUpdated(ctx, { userId, profile }) {
      await ensureProfile(ctx, userId, {
        email: String(profile.email ?? ""),
        name: typeof profile.name === "string" ? profile.name : undefined,
      });
    },
  },
});
