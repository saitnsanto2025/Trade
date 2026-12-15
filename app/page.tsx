"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AuthScreen } from "@/components/AuthScreen";
import { PendingScreen } from "@/components/PendingScreen";
import { Terminal } from "@/components/Terminal";

export default function Home() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");

  if (isLoading || (isAuthenticated && me === undefined)) {
    return (
      <main className="grid min-h-screen place-items-center text-muted" aria-busy="true">
        Loading your desk…
      </main>
    );
  }
  if (!isAuthenticated) return <AuthScreen />;
  if (!me || me.status !== "approved") return <PendingScreen email={me?.email ?? null} status={me?.status ?? "pending"} />;
  return <Terminal me={me} />;
}
