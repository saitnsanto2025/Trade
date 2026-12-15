"use node";

import { v } from "convex/values";
import { sendNotification, setVapidDetails } from "web-push";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

/**
 * Sends browser push notifications. Needs VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY on the deployment (scripts/generate-secrets.mjs makes them).
 * Devices whose subscription has expired are removed.
 */
export const send = internalAction({
  args: {
    messages: v.array(
      v.object({
        userId: v.id("users"),
        title: v.string(),
        body: v.string(),
        url: v.string(),
        tag: v.string(),
      }),
    ),
  },
  handler: async (ctx, { messages }) => {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return { sent: 0, removed: 0 };
    setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:ephraimlichuma.w@gmail.com", pub, priv);

    const userIds = [...new Set(messages.map((m) => m.userId))];
    const subs = await ctx.runQuery(internal.pushData.forUsers, { userIds });
    let sent = 0;
    const dead: string[] = [];
    for (const m of messages) {
      for (const s of subs.filter((x) => x.userId === m.userId)) {
        try {
          await sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.tag }),
            { TTL: 6 * 3600, urgency: "high" },
          );
          sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) dead.push(s.endpoint);
        }
      }
    }
    if (dead.length) await ctx.runMutation(internal.pushData.remove, { endpoints: [...new Set(dead)] });
    return { sent, removed: dead.length };
  },
});
