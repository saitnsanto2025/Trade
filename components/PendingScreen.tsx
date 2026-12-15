"use client";

import { useAuthActions } from "@convex-dev/auth/react";

export function PendingScreen({ email, status }: { email: string | null; status: string }) {
  const { signOut } = useAuthActions();
  const revoked = status === "revoked";
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="max-w-md">
        <div className="expanded text-sm font-semibold text-brass">Trade Desk</div>
        <h1 className="mt-6 text-3xl font-semibold">{revoked ? "Your access was removed" : "Waiting for approval"}</h1>
        <p className="mt-4 text-muted">
          {revoked
            ? "An admin has turned off access for this account. Contact them if you think this is a mistake."
            : "Your account is set up. An admin needs to approve it before you can see signals. This page opens your desk automatically once they do."}
        </p>
        {email && <p className="mt-4 text-sm text-faint">Signed in as {email}</p>}
        <button
          onClick={() => void signOut()}
          className="mt-8 rounded-md border border-line px-4 py-2 font-semibold hover:border-line-strong"
        >
          Sign out
        </button>
      </div>
    </main>
  );
}
