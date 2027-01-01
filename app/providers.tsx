"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { useEffect, useMemo } from "react";
import { AutoUpdate } from "@/components/AutoUpdate";
import { registerServiceWorker } from "@/lib/pwa";

const DEFAULT_URL = "https://hushed-cheetah-898.convex.cloud";

export function Providers({ children }: { children: React.ReactNode }) {
  const client = useMemo(
    () => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL ?? DEFAULT_URL),
    [],
  );
  useEffect(() => {
    void registerServiceWorker();
  }, []);
  return <ConvexAuthProvider client={client}>{children}<AutoUpdate /></ConvexAuthProvider>;
}
