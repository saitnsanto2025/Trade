/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { instructions } from "../convex/adviser";
import crons from "../convex/crons";
import { DEFAULT_SUPERADMIN, ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import { NEXT_WORDS, TOPICS, WORDS, nextWords, wordKey } from "../lib/words";
import { FEEDS, briefDay, briefPrompt, checkBrief, figuresFrom, parseFeed, pickStories, themeFor, type Story } from "../lib/brief";

const modules = import.meta.glob("../convex/**/*.ts");
const NOW = Date.UTC(2027, 0, 1, 4, 40); // 07:40 in Nairobi
const story = (over: Partial<Story> = {}): Story => ({ source: "BBC Business", title: "Oil falls 4% to $61", text: "Brent fell.", url: "https://x.test/1", at: NOW - 3_600_000, ...over });
const rss = (n: number, tag: string, base = NOW) => `<?xml version="1.0"?><rss><channel><title>Feed</title><link>https://feed.test</link>${Array.from({ length: n }, (_, i) => `<item><title><![CDATA[${tag} story ${i} &amp; more]]></title><link>https://${tag}.test/${i}</link><description>&lt;p&gt;It rose 5%.&lt;/p&gt;</description><pubDate>${new Date(base - (i + 1) * 3_600_000).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;

describe("news", () => {
  test("reads a feed: CDATA, escaped HTML and entities; drops items with no safe link or date", () => {
    expect(parseFeed(rss(1, "a"), "A")).toEqual([{ source: "A", title: "a story 0 & more", text: "It rose 5%.", url: "https://a.test/0", at: NOW - 3_600_000 }]);
    const item = (x: string) => `<item>${x}</item>`;
    expect(parseFeed(item("<title>x</title><link>javascript:alert(1)</link><pubDate>Fri, 01 Jan 2027 00:00:00 GMT</pubDate>") + item("<title>x</title><link>https://a.test</link>") + "<html>nope", "A")).toEqual([]);
  });

  test("recent stories only, no repeats, none crowding out the rest; older ones when news is slow", () => {
    const many = Array.from({ length: 30 }, (_, i) => story({ title: `T${i}`, url: `https://x.test/${i}` }));
    const picked = pickStories([...many, story({ source: "CNBC", title: "t0!", url: "https://y.test" }), story({ source: "CNBC", title: "Own", url: "https://y.test/2" }), story({ title: "Old", url: "https://x.test/old", source: "CNBC", at: NOW - 50 * 3_600_000 })], NOW);
    expect(picked.filter((s) => s.source === "BBC Business")).toHaveLength(7);
    expect(picked.filter((s) => s.source === "CNBC").map((s) => s.title)).toEqual(["Own"]);
    expect(pickStories([story({ at: NOW - 50 * 3_600_000 })], NOW)).toHaveLength(1);
    expect(pickStories([story({ at: NOW - 200 * 3_600_000 })], NOW)).toHaveLength(0);
  });

  test("a figure that isn't in the story is thrown out, and sources never come from the AI", () => {
    expect(figuresFrom("Oil dropped 4% to $61.00", story())).toBe(true);
    expect(figuresFrom("Oil dropped 14%", story())).toBe(false);
    const { news, ideas } = checkBrief({
      news: [{ id: 1, what: "Oil dropped 14%.", why: "Fuel may cost less.", url: "https://evil.test", source: "Me" }, { id: 1, what: "again" }, { id: 9, what: "x" }, { id: "2", what: "Copper rose.", why: "Up 90% soon." }],
      ideas: [{ title: "Retainers", how: "Do it.", first: "Call one.", risk: "Late pay." }, { title: "", how: "x" }],
    }, [story(), story({ title: "Copper up", url: "https://x.test/2" })]);
    expect(news).toMatchObject([{ what: "Oil falls 4% to $61", why: "Fuel may cost less.", source: "BBC Business", url: "https://x.test/1" }, { what: "Copper rose.", why: "" }]);
    expect(ideas).toHaveLength(1);
    expect(checkBrief("junk", [story()])).toEqual({ news: [], ideas: [], words: [] });
  });

  test("words: the starting set is whole and unique, and the AI's are checked", () => {
    const keys = WORDS.map((w) => wordKey(w.term));
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(NEXT_WORDS.map(wordKey)).size).toBe(NEXT_WORDS.length);
    for (const w of WORDS) expect([w.meaning, w.how, w.example].every((x) => x.length > 20) && TOPICS.includes(w.topic)).toBe(true);
    expect(["trust", "trustee", "holding company"].every((k) => keys.includes(k))).toBe(true);
    expect(nextWords(["money market funds", "Inflation"])).toEqual(["Interest rate", "Compound interest"]);
    const word = (over: Record<string, unknown>) => ({ term: "Yield", topic: "Investing", meaning: "What it pays.", how: "It moves.", example: "KES 100 pays KES 5.", ...over });
    const words = (list: unknown[], known: string[] = []) => checkBrief({ words: list }, [], known).words.map((w) => w.term);
    expect(words([word({}), word({ term: "yields" }), word({ term: "Trusts" }), word({ term: "Rate", how: "It is 9% now." }), word({ term: "Empty", example: "" }), word({ term: "B" }), word({ term: "C" })])).toEqual(["Yield", "B"]);
    expect(words([word({})], ["Yield"])).toEqual([]);
  });

  test("a brief that came without words is tried again, and keeps its ideas if that fails", async () => {
    vi.useFakeTimers({ now: NOW });
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t = convexTest(schema, modules);
    const answers = [{ news: [1, 2, 3].map((id) => ({ id, what: "x", why: "" })), ideas: [{ title: "Idea", how: "h" }] }, null];
    let calls = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (!url.includes("groq")) return new Response(rss(3, `f${FEEDS.findIndex((f) => f.url === url)}`));
      return Response.json({ choices: [{ message: { content: JSON.stringify(answers[calls++]) } }] });
    });
    await t.action(internal.brief.prepare, {});
    await t.action(internal.brief.prepare, {});
    expect(calls).toBe(2);
    expect(await t.run((ctx) => ctx.db.query("briefs").collect())).toMatchObject([{ complete: false, ideas: [{ title: "Idea" }] }]);
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks();
  });

  test("the day is Nairobi's, the theme changes daily, and old ideas aren't repeated", () => {
    expect(briefDay(Date.UTC(2026, 11, 31, 21, 30))).toBe("2027-01-01");
    expect(new Set(Array.from({ length: 8 }, (_, i) => themeFor(`2027-01-0${i + 1}`))).size).toBe(8);
    expect(briefPrompt("2027-01-01", [story()], ["Host a dinner"])).toContain("Don't repeat these recent ideas: Host a dinner.");
  });
});

describe("the morning", () => {
  let ai: () => Response;
  let feeds: (url: string) => Response;
  let asked: number;
  let known: string[];
  const good = () => Response.json({ choices: [{ message: { content: JSON.stringify({ news: [1, 2, 3, 4].map((id) => ({ id, what: `News ${"abcd"[id - 1]}.`, why: "It matters." })), ideas: [{ title: "Sell a retainer", how: "h", first: "f", risk: "r" }, { title: "Host a dinner", how: "h", first: "f", risk: "r" }], words: nextWords(known).map((term) => ({ term, topic: "Investing", meaning: "m", how: "h", example: "KES 100." })) }) } }] });
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.stubEnv("GROQ_API_KEY", "k");
    asked = 0;
    known = [];
    ai = good;
    feeds = (url) => new Response(rss(3, `f${FEEDS.findIndex((f) => f.url === url)}`, Date.now()));
    vi.stubGlobal("fetch", async (url: string) => { if (url.includes("groq")) { asked++; return ai(); } return feeds(url); });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  async function setup() {
    const t = convexTest(schema, modules);
    const user = async (email: string, role?: "admin") => {
      const id = await t.run(async (ctx) => {
        const u = await ctx.db.insert("users", { email });
        const p = await ensureProfile(ctx, u, { email });
        if (role) await ctx.db.patch(p, { status: "approved", role });
        return u;
      });
      return t.withIdentity({ subject: `${id}|s` });
    };
    const boss = await user(DEFAULT_SUPERADMIN);
    const admin = await user("a@x.co", "admin");
    const inbox = async (as: typeof boss) => (await as.query(api.notifications.inbox, {}))!.items;
    return { t, boss, admin, inbox };
  }

  test("08:00 in Nairobi exactly, every day, with the brief made before", () => {
    const all = (crons as unknown as { crons: Record<string, { name: string; schedule: Record<string, unknown> }> }).crons;
    const at = (name: string) => Object.values(all).filter((c) => c.name.replace(":default", "").includes(name)).map((c) => c.schedule);
    expect(at("remind")).toEqual([{ type: "daily", hourUTC: 5, minuteUTC: 0 }]);
    expect(at("brief:send")).toEqual([{ type: "daily", hourUTC: 5, minuteUTC: 0 }]);
    expect(at("brief:prepare").map((s) => [s.type, s.hourUTC, s.minuteUTC])).toEqual([["daily", 4, 40], ["daily", 4, 52]]);
  });

  test("made once, sent once, to the super admin only, and opens the adviser", async () => {
    const { t, boss, admin, inbox } = await setup();
    await t.action(internal.brief.prepare, {});
    await t.action(internal.brief.prepare, {});
    expect(asked).toBe(1);
    expect(await inbox(boss)).toHaveLength(0);
    expect(await t.mutation(internal.brief.send, {})).toBe(1);
    expect(await t.mutation(internal.brief.send, {})).toBe(0);
    expect(await inbox(boss)).toMatchObject([{ title: "Your morning brief", brief: true, body: "• News a.\n• News b.\n• News c.\nIdea: Sell a retainer\nNew words: Money market fund, Inflation" }]);
    expect(await inbox(admin)).toHaveLength(0);
    expect(await boss.query(api.brief.day, { day: "2027-01-01" })).toMatchObject({ day: "2027-01-01", complete: true, news: [{ source: expect.any(String) }, {}, {}, {}], ideas: [{}, {}] });
    await expect(admin.query(api.brief.day, { day: "2027-01-01" })).rejects.toThrow();
    await expect(admin.query(api.brief.archive, { today: "2027-01-02", paginationOpts: { numItems: 5, cursor: null } })).rejects.toThrow();
    await expect(admin.action(api.brief.now, {})).rejects.toThrow();
  });

  test("every past day stays, unchanged, and joins the list when its day is over", async () => {
    const { t, boss } = await setup();
    const list = async (today: string, numItems = 100) => (await boss.query(api.brief.archive, { today, paginationOpts: { numItems, cursor: null } })).page;
    await t.action(internal.brief.prepare, {});
    const first = await boss.query(api.brief.day, { day: "2027-01-01" });
    expect(await list("2027-01-01")).toEqual([]); // still today's
    for (let i = 1; i <= 60; i++) {
      vi.setSystemTime(NOW + i * 86_400_000);
      known = (await boss.query(api.brief.words, {})).map((w) => w.term);
      await t.action(internal.brief.prepare, {});
    }
    const days = (await list("2027-03-02")).map((x) => x.day);
    expect(days).toHaveLength(60);
    expect([days[0], days.at(-1)]).toEqual(["2027-03-01", "2027-01-01"]);
    expect((await list("2027-03-02", 1))[0]).toEqual({ day: "2027-03-01", stories: 4, ideas: ["Sell a retainer", "Host a dinner"] });
    expect(await boss.query(api.brief.day, { day: "2027-01-01" })).toEqual(first);
    const added = await boss.query(api.brief.words, {});
    expect(added.length).toBeGreaterThan(100);
    expect(new Set(added.map((w) => wordKey(w.term))).size).toBe(added.length); // never the same word twice
  });

  test("without the AI the headlines still go out, and it can be tried again", async () => {
    const { t, boss, inbox } = await setup();
    ai = () => new Response("busy", { status: 500 });
    feeds = (url) => (url === FEEDS[0].url ? new Response("no", { status: 503 }) : new Response(rss(3, `f${FEEDS.findIndex((f) => f.url === url)}`)));
    expect(await t.action(internal.brief.prepare, {})).toEqual({ ok: true });
    await t.mutation(internal.brief.send, {});
    expect((await inbox(boss))[0].body).toBe("• f1 story 0 & more\n• f2 story 0 & more\n• f3 story 0 & more");
    ai = good;
    expect(await boss.action(api.brief.now, {})).toEqual({ ok: true });
    expect(await boss.query(api.brief.day, { day: "2027-01-01" })).toMatchObject({ complete: true });
    expect(await t.mutation(internal.brief.send, {})).toBe(0); // not sent twice
  });

  test("if nothing was ready at 8, it is made then and sent; if no site answers, it says so", async () => {
    const { t, boss, inbox } = await setup();
    await t.mutation(internal.brief.send, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await inbox(boss)).toHaveLength(1);
    vi.setSystemTime(NOW + 86_400_000);
    feeds = () => { throw new Error("down"); };
    await t.mutation(internal.brief.send, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await inbox(boss))[0].body).toMatch(/couldn't be reached this morning/);
    expect(await boss.action(api.brief.now, {})).toMatchObject({ ok: false });
  });

  test("the chat knows the latest brief", () => {
    const text = instructions(null, NOW, null, { day: "2027-01-01", news: [{ what: "Oil fell.", why: "", source: "BBC Business", url: "https://x", at: 1 }], ideas: [{ title: "Retainers", how: "Do it.", first: "", risk: "" }] });
    expect(text).toMatch(/HIS MORNING BRIEF of 2027-01-01/);
    expect(text).toContain("- Oil fell. [BBC Business]");
  });
});
