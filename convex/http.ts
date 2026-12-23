import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { auth } from "./auth";

const http = httpRouter();
auth.addHttpRoutes(http);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Constant-time comparison so the secret can't be guessed byte by byte. */
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * POST /ingest
 * Authorization: Bearer <INGEST_SECRET>
 * Body: { "kind": "instruments" | "candles" | "signals" | "outcomes" | "readiness", ... }
 * The rest of the body is passed to the matching internal mutation in ingest.ts.
 */
http.route({
  path: "/ingest",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.INGEST_SECRET;
    if (!secret || secret.length < 24) {
      return json({ error: "INGEST_SECRET is not configured on the Convex deployment (min 24 chars)." }, 503);
    }
    const header = req.headers.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!sameSecret(token, secret)) return json({ error: "Unauthorized" }, 401);

    let body: { kind?: string; [k: string]: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Body must be JSON." }, 400);
    }
    const { kind, ...args } = body;
    try {
      switch (kind) {
        case "instruments":
          return json({ ok: true, result: await ctx.runMutation(internal.ingest.instruments, args as never) });
        case "candles":
          return json({ ok: true, result: await ctx.runMutation(internal.ingest.candles, args as never) });
        case "signals":
          return json({ ok: true, result: await ctx.runMutation(internal.ingest.signals, args as never) });
        case "outcomes":
          return json({ ok: true, result: await ctx.runMutation(internal.ingest.outcomes, args as never) });
        case "readiness":
          {
          // Crypto progress is reported by the DCA cycle engine, not the bots.
          const items = Array.isArray(args.items) ? args.items.filter((i) => i?.market !== "crypto") : args.items;
          return json({ ok: true, result: await ctx.runMutation(internal.ingest.readiness, { items } as never) });
        }
        default:
          return json({ error: `Unknown kind "${String(kind)}".` }, 400);
      }
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 422);
    }
  }),
});

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => json({ ok: true, time: Date.now() })),
});

export default http;
