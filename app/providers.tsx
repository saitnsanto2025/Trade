"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { useMemo } from "react";

const DEFAULT_URL = "https://hushed-cheetah-898.convex.cloud";

export function Providers({ children }: { children: React.ReactNode }) {
  const client = useMemo(
    () => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL ?? DEFAULT_URL),
    [],
  );
  return <ConvexAuthProvider client={client}>{children}</ConvexAuthProvider>;
}
