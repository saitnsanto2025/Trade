"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { fmtDate } from "@/lib/format";

const ROLE_LABEL = { superadmin: "Super admin", admin: "Admin", trader: "Trader" } as const;
const STATUS_CLS = { pending: "text-brass", approved: "text-buy", revoked: "text-sell" } as const;
const STATUS_LABEL = { pending: "Waiting for approval", approved: "Has access", revoked: "Access removed" } as const;

function errText(err: unknown) {
  return err instanceof Error ? err.message.replace(/^.*Uncaught Error: /, "").split("\n")[0] : String(err);
}

export function AccessPanel({ myRole, myEmail }: { myRole: string; myEmail: string }) {
  const data = useQuery(api.users.listAccess, {});
  const decide = useMutation(api.users.decide);
  const setRole = useMutation(api.users.setRole);
  const invite = useMutation(api.users.invite);
  const cancelInvite = useMutation(api.users.cancelInvite);
  const [email, setEmail] = useState("");
  const [role, setRoleInput] = useState<"trader" | "admin">("trader");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const isSuper = myRole === "superadmin";

  async function run(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: errText(err) });
    }
  }

  const pending = data?.people.filter((p) => p.status === "pending") ?? [];
  const others = data?.people.filter((p) => p.status !== "pending") ?? [];

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 lg:px-6 lg:py-8">
      <div>
        <h1 className="text-2xl font-semibold">People</h1>
        <p className="mt-1 text-muted">
          Approve new traders, give access ahead of time, or remove it. {isSuper ? "Only you can make admins." : "The super admin manages admins."}
        </p>
      </div>

      {msg && (
        <p role="status" className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-buy/40 bg-buy-soft" : "border-sell/40 bg-sell-soft"}`}>
          {msg.text}
        </p>
      )}

      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-panel px-4 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const r = await invite({ email, role });
            setEmail("");
            return r;
          }, `${email} can now use the desk once they sign up with that email.`);
        }}
      >
        <label className="min-w-0 basis-full sm:min-w-64 sm:flex-1 sm:basis-auto">
          <span className="text-sm font-semibold">Give access to an email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="mt-1.5 w-full rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass"
          />
        </label>
        <label>
          <span className="text-sm font-semibold">Role</span>
          <select
            value={role}
            onChange={(e) => setRoleInput(e.target.value as "trader" | "admin")}
            className="mt-1.5 block rounded-md border border-line bg-ink px-3 py-2 outline-none focus:border-brass"
          >
            <option value="trader">Trader</option>
            {isSuper && <option value="admin">Admin</option>}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-brass px-4 py-2 font-semibold text-ink">
          Give access
        </button>
      </form>

      <section className="rounded-lg border border-line bg-panel">
        <h2 className="border-b border-line px-4 py-3 font-semibold">Waiting for approval ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">Nobody is waiting. New sign-ups appear here.</p>
        ) : (
          <ul>
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line/60 px-4 py-3 first:border-t-0">
                <div className="min-w-0 break-words">
                  <div className="font-semibold">{p.name ?? p.email}</div>
                  <div className="text-sm text-muted">
                    {p.name && p.name !== p.email ? `${p.email}, signed` : "Signed"} up {fmtDate(p.createdAt)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => void run(() => decide({ profileId: p.id as Id<"profiles">, status: "approved" }), `Approved ${p.email}.`)}
                    className="rounded-md bg-buy px-4 py-2 text-sm font-semibold text-ink md:px-3 md:py-1.5"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => void run(() => decide({ profileId: p.id as Id<"profiles">, status: "revoked" }), `Declined ${p.email}.`)}
                    className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-sell"
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-line bg-panel">
        <h2 className="border-b border-line px-4 py-3 font-semibold">Everyone</h2>
        <div className="md:scrollbar-thin md:overflow-x-auto">
          <table className="w-full text-sm md:min-w-[640px]">
            <thead className="hidden md:table-header-group">
              <tr className="text-left text-xs text-muted">
                <th className="px-4 py-2 font-medium">Person</th>
                <th className="px-2 py-2 font-medium">Role</th>
                <th className="px-2 py-2 font-medium">Access</th>
                <th className="px-4 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {others.map((p) => {
                const self = p.email === myEmail;
                const locked = p.role === "superadmin" || self || (p.role === "admin" && !isSuper);
                return (
                  <tr key={p.id} className="block border-t border-line/60 px-4 py-3 md:table-row md:p-0">
                    <td className="block break-words md:table-cell md:px-4 md:py-2.5">
                      <div className="font-semibold">{p.name ?? p.email}</div>
                      {p.name && p.name !== p.email && <div className="text-xs text-muted">{p.email}</div>}
                    </td>
                    <td className="mt-1 inline-block pr-3 text-muted md:mt-0 md:table-cell md:px-2 md:py-2.5 md:text-text">{ROLE_LABEL[p.role]}</td>
                    <td className={`inline-block md:table-cell md:px-2 md:py-2.5 ${STATUS_CLS[p.status]}`}>{STATUS_LABEL[p.status]}</td>
                    <td className="mt-2 block md:mt-0 md:table-cell md:px-4 md:py-2.5 md:text-right">
                      {locked ? (
                        <span className="text-xs text-faint">{self ? "You" : "No changes allowed"}</span>
                      ) : (
                        <div className="flex flex-wrap gap-2 md:justify-end">
                          {isSuper && p.status === "approved" && (
                            <button
                              onClick={() =>
                                void run(
                                  () => setRole({ profileId: p.id as Id<"profiles">, role: p.role === "admin" ? "trader" : "admin" }),
                                  p.role === "admin" ? `${p.email} is now a trader.` : `${p.email} is now an admin.`,
                                )
                              }
                              className="rounded-md border border-line px-3 py-2 text-xs font-semibold md:py-1 hover:border-line-strong"
                            >
                              {p.role === "admin" ? "Make trader" : "Make admin"}
                            </button>
                          )}
                          {p.status === "approved" ? (
                            <button
                              onClick={() => void run(() => decide({ profileId: p.id as Id<"profiles">, status: "revoked" }), `Removed access for ${p.email}.`)}
                              className="rounded-md border border-line px-3 py-2 text-xs font-semibold md:py-1 hover:border-sell"
                            >
                              Remove access
                            </button>
                          ) : (
                            <button
                              onClick={() => void run(() => decide({ profileId: p.id as Id<"profiles">, status: "approved" }), `Restored access for ${p.email}.`)}
                              className="rounded-md border border-line px-3 py-2 text-xs font-semibold md:py-1 hover:border-buy"
                            >
                              Restore access
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {data && data.invites.length > 0 && (
        <section className="rounded-lg border border-line bg-panel">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Access given ahead of sign-up</h2>
          <ul>
            {data.invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 border-t border-line/60 px-4 py-3 first:border-t-0">
                <div className="min-w-0 break-words">
                  <div className="font-semibold">{i.email}</div>
                  <div className="text-xs text-muted">
                    {ROLE_LABEL[i.role]}, added by {i.invitedBy}
                  </div>
                </div>
                <button
                  onClick={() => void run(() => cancelInvite({ inviteId: i.id as Id<"invites"> }), `Cancelled access for ${i.email}.`)}
                  className="rounded-md border border-line px-3 py-1 text-xs font-semibold hover:border-sell"
                >
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
