import type { NextConfig } from "next";

// A number for this build, so open pages can tell when a newer one is live (lib/update.ts).
// Set on process.env because Next's build workers load this file again and must get the same one.
process.env.APP_BUILD ??= process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now());

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: process.env.NODE_ENV === "production" ? process.env.APP_BUILD : "dev" },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
