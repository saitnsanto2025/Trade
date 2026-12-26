"use node";

import { v } from "convex/values";
import { sendNotification, setVapidDetails } from "web-push";
import { internal } from "./_generated/api";
import { action, internalAction } from "./_generated/server";

type Device = { endpoint: string; p256dh: string; auth: string };

/** Keys come from the deployment's settings. False when they aren't there. */
function ready() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:ephraimlichuma.w@gmail.com", pub, priv);
  return true;
}

/** Sends to one device. Returns 0 when accepted, or the push service's status (-1 if it couldn't be reached). */
async function push(s: Device, m: { title: string; body: string; url: string; tag: string }): Promise<number> {
  try {
    await sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify(m),
      // Kept for a day, so a phone that is off overnight still gets it.
      { TTL: 24 * 3600, urgency: "high", timeout: 15_000 },
    );
    return 0;
  } catch (err) {
    return (err as { statusCode?: number }).statusCode ?? -1;
  }
}
const GONE = [404, 410];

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
    if (!ready()) return { sent: 0, removed: 0, failed: 0 };
    const userIds = [...new Set(messages.map((m) => m.userId))];
    const subs = await ctx.runQuery(internal.pushData.forUsers, { userIds });
    let sent = 0;
    let failed = 0;
    const dead: string[] = [];
    for (const m of messages) {
      for (const s of subs.filter((x) => x.userId === m.userId)) {
        if (dead.includes(s.endpoint)) continue;
        const status = await push(s, { title: m.title, body: m.body, url: m.url, tag: m.tag });
        if (status === 0) sent++;
        else if (GONE.includes(status)) dead.push(s.endpoint);
        else {
          failed++;
          console.error(`Push refused by ${new URL(s.endpoint).host}: ${status}`);
        }
      }
    }
    if (dead.length) await ctx.runMutation(internal.pushData.remove, { endpoints: dead });
    return { sent, removed: dead.length, failed };
  },
});

/** Sends a test to the caller's own device after a few seconds, so there is time to lock the phone. */
export const test = action({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }): Promise<{ ok: boolean; text: string }> => {
    const device: Device | null = await ctx.runQuery(internal.pushData.mine, { endpoint });
    if (!device) return { ok: false, text: "The server has no record of this device. Turn notifications off and on again." };
    if (!ready()) return { ok: false, text: "The server's notification keys are missing. The admin needs to add the VAPID keys in Convex." };
    await new Promise((f) => setTimeout(f, 8000));
    const status = await push(device, { title: "Test alert", body: "Alerts are reaching this device.", url: "/", tag: "test" });
    if (status === 0) return { ok: true, text: "Sent. If nothing appeared, allow notifications for Trade Desk in your phone's settings, and check that Focus or Do Not Disturb is off." };
    if (GONE.includes(status)) {
      await ctx.runMutation(internal.pushData.remove, { endpoints: [endpoint] });
      return { ok: false, text: "This device's registration has expired. Turn notifications off and on again." };
    }
    if (status === 401 || status === 403) return { ok: false, text: `The push service refused the server's keys (${status}). Turn notifications off and on again. If that doesn't help, the VAPID keys in Convex are wrong.` };
    return { ok: false, text: status < 0 ? "The push service couldn't be reached. Try again in a minute." : `The push service refused the message (${status}). Try again in a minute.` };
  },
});
