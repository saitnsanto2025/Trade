"use client";

import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { briefDay } from "@/lib/brief";
import { fmtDate, fmtNum, relTime } from "@/lib/format";
import { AMNESTY, CHECKED, ITEMS, RULES, comparePurchase, readBooks, type Item, type Snapshot } from "@/lib/tax/kenya";
import { TOPICS, WORDS, type Word } from "@/lib/words";
import { useNow } from "./TicketPanel";

const kes = (n: number) => `${n < 0 ? "−" : ""}KES ${fmtNum(Math.abs(Math.round(n)), 0)}`;
const FIELD = "mt-1.5 w-full rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass";
const HOUR = 3_600_000;

const STARTERS = [
  "What's the cheapest legal way to take money out of my company?",
  "Should my company or a family trust own my next property?",
  "What should I fix in my company's books before KRA looks?",
];

/** Paragraphs, "- " lists and **bold**: all the adviser is told to use. */
function Answer({ text }: { text: string }) {
  const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^#+\s*/, "");
    if (!line) {
      blocks.push({ list: false, lines: [] });
      continue;
    }
    const list = /^[-*•]\s+/.test(line);
    const last = blocks[blocks.length - 1];
    if (last && last.list === list && last.lines.length) last.lines.push(line.replace(/^[-*•]\s+/, ""));
    else blocks.push({ list, lines: [line.replace(/^[-*•]\s+/, "")] });
  }
  return (
    <div className="space-y-2.5 leading-relaxed">
      {blocks.filter((b) => b.lines.length).map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5">{b.lines.map((l, j) => <li key={j}>{bold(l)}</li>)}</ul>
        ) : (
          b.lines.map((l, j) => <p key={`${i}-${j}`}>{bold(l)}</p>)
        ),
      )}
    </div>
  );
}

const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
type BriefData = NonNullable<FunctionReturnType<typeof api.brief.day>>;

const wordQuestion = (w: Word) => `Explain "${w.term}" to me more, and how it could matter for my company and my investments.`;

function WordText({ w }: { w: Word }) {
  return (
    <>
      <p>{w.meaning}</p>
      <p className="mt-2"><span className="font-semibold">How it works: </span>{w.how}</p>
      <p className="mt-2 text-muted"><span className="font-semibold">Example: </span>{w.example}</p>
    </>
  );
}

/** Every money word explained: the starting set, and those each morning's brief has added. */
function Words({ onAsk }: { onAsk: (question: string) => void }) {
  const added = useQuery(api.brief.words, {});
  const [find, setFind] = useState("");
  const [topic, setTopic] = useState<string>("All");
  const [all, setAll] = useState(false);
  const words: (Word & { day?: string })[] = [...((added ?? []) as (Word & { day: string })[]), ...WORDS];
  const q = find.trim().toLowerCase();
  const hits = words
    .filter((w) => (topic === "All" || w.topic === topic) && (!q || `${w.term} ${w.meaning}`.toLowerCase().includes(q)))
    // A search puts the word itself before words that only mention it.
    .sort((a, b) => (q ? Number(b.term.toLowerCase().includes(q)) - Number(a.term.toLowerCase().includes(q)) : 0));
  const shown = all || q ? hits : hits.slice(0, 12);
  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold">Money words, explained</h2>
        <p className="mt-0.5 text-sm text-muted">{words.length} so far. Each morning&apos;s brief adds new ones here.</p>
      </div>
      <div className="flex flex-wrap gap-3 px-4 py-3">
        <input type="search" aria-label="Find a word" placeholder="Find a word" value={find} onChange={(e) => setFind(e.target.value)} className="min-w-0 flex-1 basis-48 rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass" />
        <select aria-label="Topic" value={topic} onChange={(e) => { setTopic(e.target.value); setAll(false); }} className="rounded-md border border-line bg-ink px-3 py-2">
          {["All", ...TOPICS].map((t) => <option key={t} value={t}>{t === "All" ? "All topics" : t}</option>)}
        </select>
      </div>
      <ul>
        {shown.map((w) => (
          <li key={w.term} className="border-t border-line/60">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3 hover:bg-raised [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="font-semibold">{w.term}</span>
                  {w.day && <span className="ml-2 text-sm text-brass">Added {longDay(w.day)}</span>}
                  <span className="mt-0.5 block text-sm text-muted group-open:hidden">{w.meaning}</span>
                </span>
                <span aria-hidden="true" className="mt-1 shrink-0 text-muted transition-transform group-open:rotate-180">▾</span>
              </summary>
              <div className="max-w-prose px-4 pb-4">
                <WordText w={w} />
                <button onClick={() => onAsk(wordQuestion(w))} className="mt-3 rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-brass">Ask about this</button>
              </div>
            </details>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="border-t border-line/60 px-4 py-4 text-muted">{q ? "That word isn't here yet. Ask about it in the chat above." : "No words here yet."}</p>}
      {shown.length < hits.length && (
        <button onClick={() => setAll(true)} className="w-full border-t border-line/60 px-4 py-3 text-sm font-semibold text-muted hover:text-text">Show all {hits.length}</button>
      )}
      <p className="border-t border-line/60 px-4 py-3 text-xs text-faint">Names and amounts in the examples are made up. Words with a date were explained by the AI, so check one with a professional before relying on it.</p>
    </section>
  );
}

/** One brief: news with its sources, and ideas that can be taken to the chat. */
function BriefBody({ b, onAsk }: { b: BriefData; onAsk: (question: string) => void }) {
  return (
    <div className="grid gap-x-8 gap-y-6 px-4 py-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <ul className="space-y-4">
        {b.news.map((n) => (
          <li key={n.url} className="break-words">
            <p className="font-semibold">{n.what}</p>
            {n.why && <p className="mt-0.5 text-muted">{n.why}</p>}
            <a href={n.url} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-sm text-muted underline hover:text-text">{n.source}, {fmtDate(n.at)}</a>
          </li>
        ))}
      </ul>
      <div className="space-y-5">
        {b.ideas.map((i) => (
          <div key={i.title} className="break-words">
            <h3 className="font-semibold text-brass">{i.title}</h3>
            <p className="mt-1">{i.how}</p>
            {i.first && <p className="mt-1.5"><span className="font-semibold">First step: </span>{i.first}</p>}
            {i.risk && <p className="mt-1.5 text-muted"><span className="font-semibold">Watch out: </span>{i.risk}</p>}
            <button onClick={() => onAsk(`Help me plan this idea step by step, with costs. ${i.title}: ${i.how}`)} className="mt-2 rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-brass">Ask about this</button>
          </div>
        ))}
        {!b.ideas.length && <p className="text-muted">The AI couldn&apos;t write this one, so these are the newest headlines as published, with no ideas.</p>}
        {b.ideas.length > 0 && <p className="text-xs text-faint">The AI wrote the ideas and shortened the news. Open the source before acting on a story, and check an idea&apos;s costs before spending.</p>}
      </div>
      {b.words.length > 0 && (
        <div className="lg:col-span-2">
          <h3 className="font-semibold">New money words</h3>
          <div className="mt-2 grid gap-x-8 gap-y-5 lg:grid-cols-2">
            {(b.words as Word[]).map((w) => <div key={w.term} className="break-words"><h4 className="mb-1 font-semibold text-brass">{w.term}</h4><WordText w={w} /></div>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** A past day in the list. Its brief is only fetched when it is opened. */
function PastBrief({ day, ideas, stories, onAsk }: { day: string; ideas: string[]; stories: number; onAsk: (question: string) => void }) {
  const [open, setOpen] = useState(false);
  const b = useQuery(api.brief.day, open ? { day } : "skip");
  return (
    <li className="border-t border-line/60">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-raised">
        <span className="min-w-0">
          <span className="block font-semibold">Morning brief of {longDay(day)}</span>
          <span className="mt-0.5 block text-sm break-words text-muted">{ideas.length ? `Ideas: ${ideas.join("; ")}` : `${stories} headlines`}</span>
        </span>
        <span aria-hidden="true" className={`mt-1 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (b ? <BriefBody b={b} onAsk={onAsk} /> : <p className="px-4 pb-4 text-muted">Opening…</p>)}
    </li>
  );
}

function Brief({ onAsk }: { onAsk: (question: string) => void }) {
  const today = briefDay(useNow()); // rolls over by itself when the page is left open
  const b = useQuery(api.brief.day, { day: today });
  const past = usePaginatedQuery(api.brief.archive, { today }, { initialNumItems: 5 });
  const make = useAction(api.brief.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await make({});
      if (!r.ok) setError(r.error);
    } catch {
      setError("That didn't go through. Try again in a minute.");
    }
    setBusy(false);
  }
  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">Today&apos;s morning brief</h2>
          <p className="mt-0.5 text-sm text-muted">{longDay(today)}</p>
        </div>
        {b !== undefined && !b?.complete && (
          <button onClick={() => void run()} disabled={busy} className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-line-strong disabled:opacity-60">
            {busy ? "Making it…" : b ? "Try again" : "Make today's now"}
          </button>
        )}
      </div>
      {error && <p role="alert" className="mx-4 mt-3 rounded-md border border-sell/40 bg-sell-soft px-3 py-2 text-sm">{error}</p>}
      {b ? <BriefBody key={today} b={b} onAsk={onAsk} /> : b === null && <p className="px-4 py-4 text-muted">Not made yet. A new brief comes every day at 8:00.</p>}
      {past.results.length > 0 && (
        <div className="border-t border-line">
          <h3 className="px-4 pt-4 pb-3 font-semibold">Earlier briefs</h3>
          <ul>{past.results.map((x) => <PastBrief key={x.day} {...x} onAsk={onAsk} />)}</ul>
          {past.status !== "Exhausted" && (
            <button onClick={() => past.loadMore(30)} disabled={past.status !== "CanLoadMore"} className="w-full border-t border-line/60 px-4 py-3 text-sm font-semibold text-muted hover:text-text disabled:opacity-60">
              {past.status === "CanLoadMore" ? "Show older briefs" : "Loading…"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Chat({ messages, ready, draft, setDraft }: { messages: { id: string; role: string; text: string; at: number }[]; ready: boolean; draft: string; setDraft: (s: string) => void }) {
  const ask = useAction(api.adviser.ask);
  const clear = useMutation(api.adviser.clear);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [messages.length, waiting]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || waiting) return;
    setError(null);
    setDraft("");
    setWaiting(question);
    try {
      const r = await ask({ question });
      if (!r.ok) {
        setError(r.error);
        setDraft(question);
      }
    } catch {
      setError("That didn't go through. Check your connection and try again.");
      setDraft(question);
    }
    setWaiting(null);
  }

  return (
    <section className="flex flex-col rounded-lg border border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="font-semibold">Ask</h2>
        {messages.length > 0 && (
          <button onClick={() => window.confirm("Delete this whole conversation?") && void clear({})} className="text-sm text-muted hover:text-text">
            Delete conversation
          </button>
        )}
      </div>
      <div ref={box} aria-live="polite" className="scrollbar-thin max-h-[60vh] space-y-4 overflow-y-auto px-4 py-4">
        {!ready && (
          <p className="text-muted">The chat needs an AI key before it can answer. In the Convex dashboard for this platform, add <code>GROQ_API_KEY</code>. The purchase check works without it.</p>
        )}
        {ready && messages.length === 0 && !waiting && (
          <div className="space-y-2">
            <p className="text-muted">Ask about tax, buying through the company, trusts, offshore companies or banking. For example:</p>
            {STARTERS.map((s) => (
              <button key={s} onClick={() => void send(s)} className="block w-full rounded-md border border-line px-3 py-2.5 text-left hover:border-brass">{s}</button>
            ))}
          </div>
        )}
        {messages.map((m) =>
          m.role === "user" ? (
            <p key={m.id} className="ml-8 rounded-lg bg-raised px-3 py-2 break-words whitespace-pre-wrap lg:ml-16">{m.text}</p>
          ) : (
            <div key={m.id} className="break-words"><Answer text={m.text} /></div>
          ),
        )}
        {waiting && (
          <>
            <p className="ml-8 rounded-lg bg-raised px-3 py-2 break-words whitespace-pre-wrap lg:ml-16">{waiting}</p>
            <p className="text-muted">Working it out…</p>
          </>
        )}
      </div>
      {error && <p role="alert" className="mx-4 mb-3 rounded-md border border-sell/40 bg-sell-soft px-3 py-2 text-sm">{error}</p>}
      <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <textarea
          id="adviser-question"
          aria-label="Your question"
          rows={2}
          maxLength={2000}
          value={draft}
          disabled={!ready}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="I want to buy a car for KES 4 million. How should I do it?"
          className="min-w-0 flex-1 resize-none rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass disabled:opacity-60"
        />
        <button type="submit" disabled={!ready || !!waiting || !draft.trim()} className="rounded-md bg-brass px-4 py-2.5 font-semibold text-ink disabled:opacity-50">Ask</button>
      </form>
    </section>
  );
}

/** How much of the company the owner holds: asked once, changed any time. */
function Ownership({ sharePct }: { sharePct: number | null }) {
  const save = useMutation(api.adviser.setShare);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editing = sharePct === null || draft !== null;
  async function submit() {
    const n = Number((draft ?? "").replace(",", ".").replace("%", ""));
    if (!(n > 0 && n <= 100)) return setError("Enter a number from 1 to 100.");
    try {
      await save({ sharePct: n });
      setError(null);
      setDraft(null);
    } catch {
      setError("That wasn't saved. Try again.");
    }
  }
  return (
    <section className="rounded-lg border border-line bg-panel px-4 py-3">
      {editing ? (
        <form className="flex flex-wrap items-center gap-x-3 gap-y-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label htmlFor="share" className="font-semibold">How much of the company do you own?</label>
          <span className="flex items-center gap-2">
            <input id="share" inputMode="decimal" value={draft ?? ""} onChange={(e) => setDraft(e.target.value)} className="num w-20 rounded-md border border-line bg-ink px-3 py-1.5 outline-none focus:border-brass" /> %
          </span>
          <button type="submit" className="rounded-md bg-brass px-3 py-1.5 font-semibold text-ink">Save</button>
          {sharePct === null && <span className="text-sm text-muted">Until you say, the figures assume you own all of it.</span>}
          {error && <span role="alert" className="text-sm text-sell">{error}</span>}
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>You own <strong className="num">{sharePct}%</strong> of the company. {sharePct < 100 && "The figures and advice allow for the other owners."}</p>
          <button onClick={() => setDraft(String(sharePct))} className="text-sm text-muted hover:text-text">Change</button>
        </div>
      )}
    </section>
  );
}

const toNumber = (s: string) => Number(s.replace(/[^\d.]/g, "")) || 0;
const withCommas = (s: string) => (toNumber(s) ? fmtNum(Math.round(toNumber(s)), 0) : "");

function PurchaseCheck({ charges, share }: { charges: boolean; share: number }) {
  const [item, setItem] = useState<Item>("car");
  const [price, setPrice] = useState("4,000,000");
  const [pay, setPay] = useState("1,200,000");
  const [years, setYears] = useState("4");
  const [privateUse, setPrivateUse] = useState(false);
  const [vat, setVat] = useState<boolean | null>(null);
  const [rural, setRural] = useState(false);
  const vatRegistered = vat ?? charges;
  const spec = ITEMS[item];
  const ready = toNumber(price) > 0 && toNumber(years) > 0;
  const r = ready ? comparePurchase({ item, price: toNumber(price), privateUse, vatRegistered, pay: toNumber(pay), years: Math.min(20, toNumber(years)), rural, share }) : null;
  const most = r ? Math.max(...r.routes.map((x) => x.profit)) : 1;
  const tick = (label: string, on: boolean, set: (v: boolean) => void) => (
    <label className="flex items-center gap-2.5 py-1">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-5 w-5 accent-[var(--color-brass)]" />
      {label}
    </label>
  );

  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold">Before you buy something</h2>
        <p className="mt-0.5 text-sm text-muted">How much company profit, before tax, each way of paying uses up. Lower is better.</p>
      </div>
      <div className="grid gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-2">
        <label><span className="text-sm font-semibold">What is it?</span>
          <select value={item} onChange={(e) => setItem(e.target.value as Item)} className={FIELD}>
            {(Object.keys(ITEMS) as Item[]).map((k) => <option key={k} value={k}>{ITEMS[k].label}</option>)}
          </select>
        </label>
        <label><span className="text-sm font-semibold">Price in KES{spec.vat ? ", with VAT" : ""}</span>
          <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} onBlur={() => setPrice(withCommas(price))} className={`num ${FIELD}`} />
        </label>
        <label><span className="text-sm font-semibold">Your taxable pay a year now, in KES</span>
          <input inputMode="numeric" value={pay} onChange={(e) => setPay(e.target.value)} onBlur={() => setPay(withCommas(pay) || "0")} className={`num ${FIELD}`} />
        </label>
        <label><span className="text-sm font-semibold">Years you&apos;d keep it</span>
          <input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} className={`num ${FIELD}`} />
        </label>
        <div className="sm:col-span-2">
          {item !== "home" && item !== "rental" && tick("My family or I would also use it", privateUse, setPrivateUse)}
          {spec.vat && tick("The company is registered for VAT", vatRegistered, setVat)}
          {spec.land && tick("It's outside a town", rural, setRural)}
        </div>
      </div>
      {r ? (
        <div className="border-t border-line px-4 py-4">
          <ul className="space-y-4">
            {r.routes.map((x) => (
              <li key={x.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="font-semibold">{x.title}{x.key === r.best && <span className="ml-2 rounded bg-brass-soft px-1.5 py-0.5 text-xs text-brass">Cheapest</span>}</span>
                  <span className="num font-semibold">{kes(x.profit)}</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-raised"><div className={`h-full rounded-full ${x.key === r.best ? "bg-brass" : "bg-line-strong"}`} style={{ width: `${(x.profit / most) * 100}%` }} /></div>
                <dl className="mt-1.5 text-sm text-muted">
                  {x.steps.filter((s) => Math.round(s.amount) !== 0).map((s) => (
                    <div key={s.label} className="flex justify-between gap-4"><dt>{s.label}</dt><dd className="num whitespace-nowrap">{kes(s.amount)}</dd></div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <ul className="mt-4 list-disc space-y-1 border-t border-line/60 pt-3 pl-5 text-sm">
            {r.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
          <p className="mt-3 text-xs text-faint">Assumes you live in Kenya and the company makes enough profit. Leaves out NSSF, running costs and what you&apos;d sell it for.</p>
        </div>
      ) : (
        <p className="border-t border-line px-4 py-4 text-muted">Enter a price and how long you&apos;d keep it.</p>
      )}
    </section>
  );
}

function Books({ books, linkReady, sharePct }: { books: Snapshot | null; linkReady: boolean; sharePct: number | null }) {
  const refresh = useAction(api.adviser.refreshBooks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);
  const load = async () => {
    setBusy(true);
    try {
      const r = await refresh({});
      setError(r.ok ? null : r.error);
    } catch {
      setError("The books couldn't be updated. Try again in a minute.");
    }
    setBusy(false);
  };
  // Bring the figures up to date when the page opens, if they're over an hour old.
  useEffect(() => {
    if (tried.current || !linkReady) return;
    tried.current = true;
    if (books && Date.now() - books.asOf < HOUR) return;
    const t = setTimeout(() => void load());
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkReady]);

  const part = sharePct !== null && sharePct < 100;
  const b = books && readBooks(books, (sharePct ?? 100) / 100);
  const rows: [string, number][] = b && books ? [
    ["Sales invoiced, before VAT", b.invoiced],
    ["Running costs", b.costs],
    ["Rough profit", b.profit],
    ["Rough company tax at 30%", b.tax],
    ...(part ? [[`Your ${sharePct}% of profit after tax`, b.yours], ["In your hand if it were all paid out", b.yoursInHand]] as [string, number][] : []),
    ["VAT on your invoices", b.vat],
    ["Money received", b.received],
    ["Invoices not yet paid", books.outstanding],
    ["Equipment bought", b.equipment],
    ["Personal and family spending", b.owner],
  ] : [];
  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">{books?.business ?? "Your company's books"}</h2>
          {books && <p className="mt-0.5 text-sm text-muted">{part ? "The whole company, last" : "Last"} 12 months, updated {relTime(books.asOf)}</p>}
        </div>
        {linkReady && <button onClick={() => void load()} disabled={busy} className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-line-strong disabled:opacity-60">{busy ? "Updating…" : "Update"}</button>}
      </div>
      {error && <p role="alert" className="mx-4 mt-3 rounded-md border border-sell/40 bg-sell-soft px-3 py-2 text-sm">{error}</p>}
      {b ? (
        <div className="px-4 py-4">
          <dl>
            {rows.map(([label, n]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-line/60 py-1.5 last:border-b-0"><dt className="text-muted">{label}</dt><dd className="num font-semibold whitespace-nowrap">{kes(n)}</dd></div>
            ))}
          </dl>
          {b.flags.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Needs attention</h3>
              <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-sm">{b.flags.map((f) => <li key={f}>{f}</li>)}</ul>
            </>
          )}
          <p className="mt-3 text-xs text-faint">Worked out from what is recorded on the company platform. It isn&apos;t a tax return: write-offs, salaries or costs that aren&apos;t recorded there will change it.</p>
        </div>
      ) : (
        <p className="px-4 py-4 text-muted">
          {linkReady ? (busy ? "Fetching your figures…" : "No figures yet.") : <>Not connected yet. Add <code>FINANCE_SHARE_URL</code> and <code>FINANCE_SHARE_SECRET</code> in the Convex dashboard for this platform.</>}
        </p>
      )}
    </section>
  );
}

const STRUCTURE = [
  { name: "Family trust at the top", video: "Irrevocable trust", does: "Owns the holding company and family property, so it passes to your children without being sold or split. Moving property into a registered family trust has no capital gains tax or stamp duty.", cost: "You no longer own what you put in. It can't trade, must be registered, name who really benefits and file every year. Its income is still taxed." },
  { name: "Holding company", video: "Wyoming holding company", does: "Owns your other companies. Dividends paid up to it are not taxed if it holds at least 12.5% of the votes, so profit from one business can fund another.", cost: "Its own accounts and returns. Registering it abroad doesn't help: run from Kenya, it's taxed as Kenyan. Money reaching you is still taxed at 5%." },
  { name: "A company for each business", video: "Operating, media, rentals and property companies", does: "A debt or lawsuit in one usually can't reach the others. The company that owns a building can rent it to the one that trades from it.", cost: "Accounts and returns for each one, and real prices and contracts between them. Banks often ask you to guarantee loans personally, which undoes the protection." },
];

export function AdviserPanel() {
  const data = useQuery(api.adviser.state, {});
  const [now] = useState(() => Date.now());
  const [draft, setDraft] = useState("");
  const askAbout = (question: string) => {
    setDraft(question);
    const box = document.getElementById("adviser-question");
    box?.scrollIntoView({ block: "center", behavior: "smooth" });
    box?.focus({ preventScroll: true });
  };
  return (
    <main className="mx-auto max-w-[1300px] space-y-5 px-4 py-6 lg:px-6 lg:py-8">
      <div>
        <h1 className="text-2xl font-semibold">Money adviser</h1>
        <p className="mt-1 max-w-prose text-muted">Your morning brief, legal ways to pay less tax in Kenya, and the best way to buy and own things. Only you can open this page.</p>
      </div>
      {now < AMNESTY.until && (
        <p className="rounded-lg border border-brass/60 bg-brass-soft px-4 py-3">
          {AMNESTY.text} <a href={AMNESTY.url} target="_blank" rel="noreferrer" className="font-semibold text-brass underline">Read KRA&apos;s rules</a>
        </p>
      )}
      <Brief onAsk={askAbout} />
      {data && <Ownership sharePct={data.sharePct} />}
      {data ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-5">
            <Chat messages={data.messages} ready={data.chatReady} draft={draft} setDraft={setDraft} />
            <Books books={data.books} linkReady={data.linkReady} sharePct={data.sharePct} />
          </div>
          <PurchaseCheck charges={!data.books || readBooks(data.books).vat > 0} share={(data.sharePct ?? 100) / 100} />
        </div>
      ) : (
        <p className="text-muted">Opening…</p>
      )}

      <section className="rounded-lg border border-line bg-panel">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-semibold">The trust and holding company setup, in Kenya</h2>
          <p className="mt-0.5 max-w-prose text-sm text-muted">The American video shows a way to protect assets. It doesn&apos;t make tax disappear, there or here.</p>
        </div>
        <ul>
          {STRUCTURE.map((s) => (
            <li key={s.name} className="grid gap-x-6 gap-y-2 border-t border-line/60 px-4 py-4 first:border-t-0 md:grid-cols-[200px_1fr_1fr]">
              <div><h3 className="font-semibold">{s.name}</h3><p className="text-sm text-muted">In the video: {s.video}</p></div>
              <p><span className="block text-sm font-semibold text-muted">What it does</span>{s.does}</p>
              <p><span className="block text-sm font-semibold text-muted">What it costs you</span>{s.cost}</p>
            </li>
          ))}
        </ul>
      </section>

      <Words onAsk={askAbout} />

      <details className="rounded-lg border border-line bg-panel">
        <summary className="cursor-pointer px-4 py-3 font-semibold">The {RULES.length} tax rules it uses, checked {fmtDate(CHECKED)}</summary>
        <ul className="border-t border-line">
          {RULES.map((r) => (
            <li key={r.title} className="border-t border-line/60 px-4 py-3 first:border-t-0">
              <h3 className="font-semibold">{r.title}</h3>
              <p className="max-w-prose">{r.text}</p>
              <a href={r.url} target="_blank" rel="noreferrer" className="text-sm text-muted underline hover:text-text">{r.source}</a>
            </li>
          ))}
        </ul>
      </details>
      <p className="max-w-prose text-xs leading-relaxed text-faint">
        This is software, not a licensed tax adviser, and it can be wrong. Have a Kenyan tax adviser or advocate confirm before you sign for a trust, a property or a new company.
        Your questions and the company&apos;s totals are sent to Groq, the AI service, to write each answer. Tax rules change, usually every July.
      </p>
    </main>
  );
}
