"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui";
import type { Category } from "./types";

type Entry = { status: "WAITING" | "OFFERED"; position: number };

export function WaitlistJoin({
  showId,
  categories,
  isAuthed,
  initial,
}: {
  showId: string;
  categories: Category[];
  isAuthed: boolean;
  initial: Record<string, Entry>;
}) {
  const router = useRouter();
  const [state, setState] = useState<Record<string, { kind: "idle" | "joining" | "joined" | "error"; position?: number; message?: string }>>(
    () => {
      const s: Record<string, { kind: "joined" | "idle"; position?: number }> = {};
      for (const c of categories) s[c.id] = initial[c.id] ? { kind: "joined", position: initial[c.id]!.position } : { kind: "idle" };
      return s;
    },
  );

  const join = async (categoryId: string) => {
    if (!isAuthed) {
      router.push(`/login?next=${encodeURIComponent(`/shows/${showId}`)}`);
      return;
    }
    setState((p) => ({ ...p, [categoryId]: { kind: "joining" } }));
    const res = await fetch("/api/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ showId, categoryId }),
    });
    const body = await res.json().catch(() => null);
    if (res.ok) {
      setState((p) => ({ ...p, [categoryId]: { kind: "joined", position: body.position } }));
    } else if (body?.error?.code === "ALREADY_WAITLISTED") {
      setState((p) => ({ ...p, [categoryId]: { kind: "joined" } }));
    } else {
      setState((p) => ({ ...p, [categoryId]: { kind: "error", message: body?.error?.message ?? "Could not join" } }));
    }
  };

  return (
    <section className="rounded-xl border border-[color-mix(in_srgb,var(--marquee)_25%,var(--line))] bg-[color-mix(in_srgb,var(--marquee)_4%,var(--paper-2))] p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="eyebrow">Sold out</div>
          <h3 className="mt-1 font-display text-xl text-[var(--ink)]">Join the waitlist</h3>
          <p className="mt-1 max-w-md text-sm text-[var(--muted)]">
            If someone cancels, the seat is offered to the next person in line with a time-limited link
            to complete the booking.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {categories.map((c) => {
          const st = state[c.id]!;
          return (
            <li key={c.id} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-white px-4 py-3">
              <div>
                <div className="text-sm font-medium">{c.name}</div>
                <div className="font-mono text-xs text-[var(--muted)]">{formatMoney(c.priceMinor, c.currency as "INR")}</div>
              </div>
              {st.kind === "joined" ? (
                <Badge tone="green">On the list{st.position ? ` · #${st.position}` : ""}</Badge>
              ) : (
                <button
                  onClick={() => join(c.id)}
                  disabled={st.kind === "joining"}
                  className="h-9 rounded-md bg-[var(--marquee)] px-3.5 text-sm font-medium text-white hover:bg-[#9d1026] disabled:opacity-50"
                >
                  {st.kind === "joining" ? "Joining…" : "Join waitlist"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
