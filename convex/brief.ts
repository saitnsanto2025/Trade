import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { nextWords, wordKey, type Word } from "../lib/words";
import { FEEDS, briefDay, briefPrompt, briefText, checkBrief, parseFeed, pickStories, plainNews, type Idea, type News } from "../lib/brief";
import { internal } from "./_generated/api";
import { action, internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import { requireSuperadmin } from "./lib/access";
import { deliverTo } from "./notifications";

/**
 * The super admin's morning brief: prepared from 07:40 Nairobi time, sent at
 * 08:00 (see crons.ts), and kept for good in the Money adviser. Uses GROQ_API_KEY, and
 * ADVISER_MODEL if set. Without the AI the headlines still go out.
 */
const MODEL = "openai/gpt-oss-120b";

const newsArg = v.object({ what: v.string(), why: v.string(), source: v.string(), url: v.string(), at: v.number() });
const ideaArg = v.object({ title: v.string(), how: v.string(), first: v.string(), risk: v.string() });
const wordArg = v.object({ term: v.string(), topic: v.string(), meaning: v.string(), how: v.string(), example: v.string() });

/** One day's brief in full, exactly as it was made. */
export const day = query({
  args: { day: v.string() },
  handler: async (ctx, { day }) => {
    await requireSuperadmin(ctx);
    const b = await ctx.db.query("briefs").withIndex("by_day", (q) => q.eq("day", day)).unique();
    return b && { day: b.day, news: b.news, ideas: b.ideas, words: b.words ?? [], complete: b.complete };
  },
});

/** Every brief before `today`, newest first: only what the list shows. */
export const archive = query({
  args: { today: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { today, paginationOpts }) => {
    await requireSuperadmin(ctx);
    const r = await ctx.db.query("briefs").withIndex("by_day", (q) => q.lt("day", today)).order("desc").paginate(paginationOpts);
    return { ...r, page: r.page.map((b) => ({ day: b.day, ideas: b.ideas.map((i) => i.title), stories: b.news.length })) };
  },
});

/** Words the brief has added so far, newest first. */
export const words = query({
  args: {},
  handler: async (ctx) => {
    await requireSuperadmin(ctx);
    const rows = await ctx.db.query("words").withIndex("by_day").order("desc").take(3000);
    return rows.map(({ day, term, topic, meaning, how, example }) => ({ day, term, topic, meaning, how, example }));
  },
});

export const status = internalQuery({
  args: { day: v.string() },
  handler: async (ctx, { day }) => {
    const today = await ctx.db.query("briefs").withIndex("by_day", (q) => q.eq("day", day)).unique();
    const past = await ctx.db.query("briefs").withIndex("by_day").order("desc").take(10);
    return { complete: today?.complete ?? false, ideas: past.flatMap((b) => b.ideas.map((i) => i.title)), words: (await ctx.db.query("words").withIndex("by_day").take(3000)).map((w) => w.term) };
  },
});

export const save = internalMutation({
  args: { day: v.string(), news: v.array(newsArg), ideas: v.array(ideaArg), words: v.array(wordArg), complete: v.boolean() },
  handler: async (ctx, b) => {
    const old = await ctx.db.query("briefs").withIndex("by_day", (q) => q.eq("day", b.day)).unique();
    if (old?.complete) return; // a slower second run never replaces a good one
    if (old?.ideas.length && !b.ideas.length) return; // nor a failed one a partly good one
    if (old?.words?.length) b.words = old.words;
    else {
      const fresh = [];
      for (const w of b.words) {
        const key = wordKey(w.term);
        if (await ctx.db.query("words").withIndex("by_key", (q) => q.eq("key", key)).unique()) continue;
        await ctx.db.insert("words", { ...w, key, day: b.day });
        fresh.push(w);
      }
      b.words = fresh;
    }
    if (old) await ctx.db.patch(old._id, b);
    else await ctx.db.insert("briefs", b);
  },
});

type Result = { ok: true } | { ok: false; error: string };

async function write(day: string, stories: Parameters<typeof checkBrief>[1], past: string[], known: string[]): Promise<{ news: News[]; ideas: Idea[]; words: Word[] } | null> {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const send = () => fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.ADVISER_MODEL || MODEL, temperature: 0.4, max_completion_tokens: 4000, response_format: { type: "json_object" },
      messages: [{ role: "user", content: briefPrompt(day, stories, past, nextWords(known), known) }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  try {
    let res = await send();
    if (res.status === 429) {
      await new Promise((f) => setTimeout(f, Math.min(60, Number(res.headers.get("retry-after")) || 20) * 1000));
      res = await send();
    }
    if (!res.ok) {
      console.error("brief: AI answered", res.status, (await res.text()).slice(0, 200));
      return null;
    }
    const checked = checkBrief(JSON.parse((await res.json())?.choices?.[0]?.message?.content ?? "null"), stories, known);
    return checked.news.length >= Math.min(3, stories.length) ? checked : null;
  } catch (e) {
    console.error("brief:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Gathers the news and writes today's brief, unless a complete one is there. */
export const prepare = internalAction({
  args: { thenSend: v.optional(v.boolean()) },
  handler: async (ctx, { thenSend }): Promise<Result> => {
    const now = Date.now();
    const day = briefDay(now);
    const { complete, ideas, words } = await ctx.runQuery(internal.brief.status, { day });
    let result: Result = { ok: true };
    if (!complete) {
      const got = await Promise.all(FEEDS.map(async ({ source, url }) => {
        try {
          const res = await fetch(url, { headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "TradeDesk/1.0 (private news reader)" }, signal: AbortSignal.timeout(12_000) });
          if (!res.ok) throw new Error(String(res.status));
          const items = parseFeed(await res.text(), source);
          if (!items.length) throw new Error("no stories in it");
          return items;
        } catch (e) {
          console.warn(`brief: ${source} feed failed:`, e instanceof Error ? e.message : e);
          return [];
        }
      }));
      const stories = pickStories(got.flat(), now);
      if (!stories.length) result = { ok: false, error: "None of the news sites could be reached. Try again in a few minutes." };
      else {
        const written = await write(day, stories, ideas, words);
        // Without the AI: the newest story from each source, in the source's own words.
        const plain = FEEDS.flatMap((f) => stories.find((s) => s.source === f.source) ?? []).map(plainNews);
        await ctx.runMutation(internal.brief.save, { day, news: written?.news ?? plain, ideas: written?.ideas ?? [], words: written?.words ?? [], complete: !!written?.ideas.length && !!written.words.length });
      }
    }
    if (thenSend) await ctx.runMutation(internal.brief.send, { last: true });
    return result;
  },
});

/** Runs at 08:00. If the brief isn't ready it is made at once and sent as soon as it is. */
export const send = internalMutation({
  args: { last: v.optional(v.boolean()) },
  handler: async (ctx, { last }) => {
    const day = briefDay(Date.now());
    const b = await ctx.db.query("briefs").withIndex("by_day", (q) => q.eq("day", day)).unique();
    if (b?.sentAt) return 0;
    if (!b && !last) {
      await ctx.scheduler.runAfter(0, internal.brief.prepare, { thenSend: true });
      return 0;
    }
    let sent = 0;
    for (const p of await ctx.db.query("profiles").collect()) {
      if (p.role !== "superadmin") continue;
      sent += await deliverTo(ctx, p.userId, {
        kind: "signal", market: "us", tone: "neutral", brief: true, title: "Your morning brief",
        body: b ? briefText(b) : "The news sites couldn't be reached this morning. Open the Money adviser to try again.",
      });
    }
    if (b) await ctx.db.patch(b._id, { sentAt: Date.now() });
    return sent;
  },
});

/** Makes today's brief when asked, without sending a notification. */
export const now = action({
  args: {},
  handler: async (ctx): Promise<Result> => {
    await ctx.runQuery(internal.adviser.context, {}); // super admin only
    return await ctx.runAction(internal.brief.prepare, {});
  },
});
