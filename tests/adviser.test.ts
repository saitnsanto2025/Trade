/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { cleanBooks, instructions, runTool, signFinanceRequest } from "../convex/adviser";
import { DEFAULT_SUPERADMIN, ensureProfile } from "../convex/lib/access";
import schema from "../convex/schema";
import { AMNESTY, comparePurchase, payTax, readBooks, viaDividend, viaPay, type Purchase, type Snapshot } from "../lib/tax/kenya";

const modules = import.meta.glob("../convex/**/*.ts");
const SECRET = "a-long-shared-secret-for-the-finance-link-0123";
const month = (over: Record<string, unknown> = {}) => ({ month: "2026-12", received: 0, invoiced: 0, vat: 0, spent: [] as { category: string; amount: number }[], ...over });
const wire = (over: Record<string, unknown> = {}) => ({ business: "Test Ltd", etims: true, currency: "KES", asOf: Date.now(), outstanding: 10, months: [month({ invoiced: 100_000, vat: 16_000 })], ...over });

async function user(t: ReturnType<typeof convexTest>, email: string, role?: "admin" | "trader") {
  const id = await t.run(async (ctx) => {
    const u = await ctx.db.insert("users", { email });
    const p = await ensureProfile(ctx, u, { email });
    if (role) await ctx.db.patch(p, { status: "approved", role });
    return u;
  });
  return t.withIdentity({ subject: `${id}|s` });
}
const buy = (over: Partial<Purchase> = {}): Purchase => ({ item: "car", price: 4_000_000, privateUse: false, vatRegistered: true, pay: 1_200_000, years: 4, rural: false, ...over });
const route = (p: Purchase, key: string) => comparePurchase(p).routes.find((r) => r.key === key)!;

describe("tax arithmetic, against figures worked out by hand", () => {
  test("tax on pay", () => {
    expect(payTax(288_000)).toBe(0);
    expect(payTax(388_000)).toBeCloseTo(28_800 + 25_000 - 28_800);
    expect(payTax(1_200_000)).toBeCloseTo(25_000 + 812_000 * 0.3);
    expect(payTax(10_000_000)).toBeCloseTo(25_000 + 5_612_000 * 0.3 + 3_600_000 * 0.325 + 400_000 * 0.35);
  });

  test("getting money out: 100 as a dividend uses 150.38 of profit; pay lands what was asked", () => {
    expect(viaDividend(100)).toBeCloseTo(150.376, 2);
    const gross = viaPay(500_000, 1_200_000) / 1.015;
    const taxable = gross * (1 - 0.0425);
    expect(taxable - (payTax(1_200_000 + taxable) - payTax(1_200_000))).toBeCloseTo(500_000, 0);
  });

  test("a car: no VAT back, write-off stops at 3 million", () => {
    expect(route(buy(), "company").profit).toBeCloseTo((4_000_000 - 0.3 * 3_000_000) / 0.7, 0);
    expect(comparePurchase(buy()).best).toBe("company");
  });

  test("a van: VAT back and fully written off, so no tax is lost", () => {
    const r = route(buy({ item: "van" }), "company");
    expect(r.profit).toBeCloseTo(4_000_000 / 1.16, 0);
    expect(r.tax).toBeCloseTo(0, 0);
    expect(route(buy({ item: "van", vatRegistered: false }), "company").profit).toBeCloseTo(4_000_000, 0);
  });

  test("private use of a company car is charged at 24% of its cost a year", () => {
    const extra = route(buy({ privateUse: true }), "company").profit - route(buy(), "company").profit;
    const tax = 4 * (payTax(1_200_000 + 960_000) - payTax(1_200_000));
    expect(extra).toBeGreaterThanOrEqual(tax);
    expect(extra).toBeLessThanOrEqual(viaDividend(tax) + 1);
  });

  test("private things in the company's name never look like a saving", () => {
    for (const p of [buy({ item: "home" }), buy({ item: "furniture", privateUse: true }), buy({ item: "computer", privateUse: true })]) {
      expect(route(p, "company").profit).toBeCloseTo(route(p, "dividend").profit, 0);
      expect(comparePurchase(p).best).not.toBe("company");
    }
  });

  test("stamp duty: 4% in towns, 2% outside", () => {
    expect(route(buy({ item: "land" }), "company").profit).toBeCloseTo(4_160_000 / 0.7, 0);
    expect(route(buy({ item: "land", rural: true }), "company").profit).toBeCloseTo(4_080_000 / 0.7, 0);
  });

  test("a part owner: the dividend is sized so your part covers the price; tax on you is unchanged", () => {
    const all = comparePurchase(buy());
    const part = comparePurchase(buy({ share: 0.4 }));
    expect(all.payout).toBeNull();
    expect(part.payout! * 0.4 * 0.95).toBeCloseTo(4_000_000, 0);
    expect(part.routes.map((r) => r.profit)).toEqual(all.routes.map((r) => r.profit));
    expect(part.notes.join()).toMatch(/other owners get 60%/);
    expect(comparePurchase(buy({ share: 0.4, privateUse: true })).notes.join()).toMatch(/written agreement/);
    for (const share of [0, -1, 1.2, NaN]) expect(() => comparePurchase(buy({ share }))).toThrow();
  });

  test("the steps always add up to the total", () => {
    for (const item of ["car", "van", "computer", "furniture", "commercial", "rental", "land", "home"] as const)
      for (const privateUse of [true, false])
        for (const pay of [0, 1_200_000, 20_000_000])
          for (const r of comparePurchase(buy({ item, privateUse, pay })).routes) expect(r.steps.reduce((a, s) => a + s.amount, 0)).toBeCloseTo(r.profit, 0);
  });
});

describe("reading the books", () => {
  const books = (over: Partial<Snapshot["months"][number]>): Snapshot => ({ business: "T", etims: true, asOf: 1, outstanding: 0, months: [month({ month: "2025-01", invoiced: 9e9 }), ...Array.from({ length: 12 }, () => month(over))] });
  test("last 12 months only; owner spending, taxes and equipment aren't running costs", () => {
    const b = readBooks(books({ invoiced: 100, vat: 16, spent: [{ category: "Rent", amount: 30 }, { category: "Personal", amount: 20 }, { category: "Taxes & Compliance", amount: 5 }, { category: "Equipment", amount: 7 }] }));
    expect(b).toMatchObject({ invoiced: 1200, costs: 360, owner: 240, equipment: 84, taxes: 60, profit: 840 });
    expect(b.tax).toBeCloseTo(252);
    expect(b.flags.join()).toMatch(/Personal, family/);
  });
  test("your part of the profit, after company tax and then dividend tax", () => {
    const b = readBooks(books({ invoiced: 1000 }), 0.4);
    expect(b.yours).toBeCloseTo(12_000 * 0.7 * 0.4);
    expect(b.yoursInHand).toBeCloseTo(12_000 * 0.7 * 0.4 * 0.95);
  });
  test("flags sales over the VAT threshold with no VAT", () => {
    expect(readBooks(books({ invoiced: 500_000 })).flags.join()).toMatch(/KES 5 million/);
    expect(readBooks(books({ invoiced: 500_000, vat: 80_000 })).flags.join()).not.toMatch(/KES 5 million/);
  });
  test("refuses figures in a shape it doesn't know", () => {
    expect(cleanBooks(wire())).toMatchObject({ business: "Test Ltd", outstanding: 10 });
    for (const bad of [null, {}, wire({ currency: "USD" }), wire({ months: [month({ invoiced: "1" })] }), wire({ months: [month({ month: "Dec" })] })]) expect(cleanBooks(bad)).toBeNull();
  });
});

describe("the adviser", () => {
  let calls: { url: string; init: RequestInit }[] = [];
  let answers: (() => Response)[] = [];
  beforeEach(() => {
    calls = [];
    answers = [];
    vi.stubEnv("GROQ_API_KEY", "test");
    vi.stubEnv("FINANCE_SHARE_URL", "https://company.test/");
    vi.stubEnv("FINANCE_SHARE_SECRET", SECRET);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return answers.shift()!();
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const says = (content: string) => () => Response.json({ choices: [{ message: { role: "assistant", content } }] });

  test("only the super admin can open it, ask, update or delete", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, DEFAULT_SUPERADMIN);
    for (const other of [await user(t, "admin@x.co", "admin"), await user(t, "trader@x.co", "trader"), t as unknown as typeof boss]) {
      await expect(other.query(api.adviser.state, {})).rejects.toThrow();
      await expect(other.action(api.adviser.ask, { question: "hi" })).rejects.toThrow();
      await expect(other.action(api.adviser.refreshBooks, {})).rejects.toThrow();
      await expect(other.mutation(api.adviser.clear, {})).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
    expect(await boss.query(api.adviser.state, {})).toMatchObject({ chatReady: true, linkReady: true, books: null, messages: [] });
  });

  test("uses the calculator for figures, saves the talk, remembers it, and deletes it", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, DEFAULT_SUPERADMIN);
    const args = JSON.stringify({ item: "car", price: 4_000_000, privateUse: false, vatRegistered: true, pay: 1_200_000, years: 4, rural: false });
    answers = [
      () => Response.json({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "compare_purchase", arguments: args } }] } }] }),
      says("Let the company buy it."),
      says("As I said."),
    ];
    expect(await boss.action(api.adviser.ask, { question: "A car?" })).toEqual({ ok: true });
    const second = JSON.parse(String(calls[1].init.body));
    expect(second.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(second.messages.at(-1).content).toContain("4428571");
    expect((await boss.query(api.adviser.state, {})).messages.map((m) => m.text)).toEqual(["A car?", "Let the company buy it."]);
    await boss.action(api.adviser.ask, { question: "Sure?" });
    expect(JSON.parse(String(calls[2].init.body)).messages.map((m: { content: string }) => m.content).slice(1)).toEqual(["A car?", "Let the company buy it.", "Sure?"]);
    await boss.mutation(api.adviser.clear, {});
    expect((await boss.query(api.adviser.state, {})).messages).toEqual([]);
  });

  test("the owner's share is saved, private, and reaches the AI and its calculator", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, DEFAULT_SUPERADMIN);
    const admin = await user(t, "admin@x.co", "admin");
    await expect(admin.mutation(api.adviser.setShare, { sharePct: 90 })).rejects.toThrow();
    await expect(boss.mutation(api.adviser.setShare, { sharePct: 0 })).rejects.toThrow();
    expect((await boss.query(api.adviser.state, {})).sharePct).toBeNull();
    await boss.mutation(api.adviser.setShare, { sharePct: 50 });
    await boss.mutation(api.adviser.setShare, { sharePct: 40 });
    expect((await boss.query(api.adviser.state, {})).sharePct).toBe(40);
    const args = JSON.stringify({ item: "car", price: 4_000_000, privateUse: false, vatRegistered: true, pay: 0, years: 4, rural: false });
    answers = [() => Response.json({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c", type: "function", function: { name: "compare_purchase", arguments: args } }] } }] }), says("ok")];
    await boss.action(api.adviser.ask, { question: "q" });
    const sent = JSON.parse(String(calls[1].init.body)).messages;
    expect(sent[0].content).toMatch(/holds 40% of the company; other people hold the other 60%/);
    expect(sent.at(-1).content).toContain('"totalDividendCompanyMustPayAllOwners":10526316');
    expect(instructions(null, 0)).toMatch(/don't know how much of the company/);
  });

  test("a failed answer is explained and nothing is saved", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, DEFAULT_SUPERADMIN);
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [() => new Response("no", { status: 401 }), () => { throw new Error("down"); }];
    expect(await boss.action(api.adviser.ask, { question: "a" })).toMatchObject({ ok: false, error: expect.stringMatching(/GROQ_API_KEY/) });
    expect(await boss.action(api.adviser.ask, { question: "a" })).toMatchObject({ ok: false, error: expect.stringMatching(/couldn't be reached/) });
    vi.stubEnv("GROQ_API_KEY", "");
    expect(await boss.action(api.adviser.ask, { question: "a" })).toMatchObject({ ok: false, error: expect.stringMatching(/missing/) });
    expect((await boss.query(api.adviser.state, {})).messages).toEqual([]);
  });

  test("fetches the books signed, keeps only the latest, and keeps old ones when the link fails", async () => {
    const t = convexTest(schema, modules);
    const boss = await user(t, DEFAULT_SUPERADMIN);
    answers = [() => Response.json(wire()), () => Response.json(wire({ outstanding: 99 })), () => new Response("", { status: 401 }), () => Response.json({ hello: 1 })];
    expect(await boss.action(api.adviser.refreshBooks, {})).toEqual({ ok: true });
    const h = new Headers(calls[0].init.headers);
    expect(calls[0].url).toBe("https://company.test/finance/summary");
    expect(h.get("x-finance-signature")).toBe(await signFinanceRequest(SECRET, "{}", h.get("x-finance-timestamp")!, h.get("x-finance-nonce")!));
    expect(String(calls[0].init.body) + JSON.stringify([...h])).not.toContain(SECRET);
    await boss.action(api.adviser.refreshBooks, {});
    expect(await boss.action(api.adviser.refreshBooks, {})).toMatchObject({ ok: false, error: expect.stringMatching(/same on both sides/) });
    expect(await boss.action(api.adviser.refreshBooks, {})).toMatchObject({ ok: false });
    expect((await boss.query(api.adviser.state, {})).books?.outstanding).toBe(99);
    expect(await t.run((ctx) => ctx.db.query("companyBooks").collect())).toHaveLength(1);
  });

  test("the signature matches the company platform's own", async () => {
    // Made with signMessage(secret, "trade->finance", …) in the company platform's convex/lib/guard.ts.
    expect(await signFinanceRequest(SECRET, "{}", "1798390000000", "abcdefghijklmnop1234")).toBe("c49a2195f7fc39784dcd49a78534b303945f894a6c453b7ff5004a892cf017ec");
  });

  test("its instructions refuse evasion, carry the books, and drop the amnesty once it ends", () => {
    const text = instructions(null, AMNESTY.until - 1);
    expect(text).toMatch(/Never help hide income/);
    expect(text).toMatch(/not connected/);
    expect(text).toMatch(/amnesty ends/);
    expect(instructions(cleanBooks(wire()), AMNESTY.until)).not.toMatch(/amnesty ends/);
    expect(instructions(cleanBooks(wire()), AMNESTY.until)).toContain('"salesBeforeVat":100000');
    expect(runTool("not json")).toHaveProperty("error");
    expect(runTool('{"item":"yacht"}')).toEqual({ error: "Unknown item." });
  });
});
