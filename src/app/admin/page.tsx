import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { Badge, EmptyState, Eyebrow } from "@/components/ui";
import { outboxHealth } from "@/server/admin/outbox";
import { RetryButton } from "@/features/admin/retry-button";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (user.role !== "ADMIN") redirect("/");

  const { counts, problems } = await outboxHealth();
  const venues = await prisma.venue.findMany({
    include: { _count: { select: { layouts: true, categories: true, shows: true } } },
    orderBy: { name: "asc" },
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Eyebrow>Admin</Eyebrow>
      <h1 className="mt-2 font-display text-3xl text-[var(--ink)]">Operations</h1>

      <section className="mt-6">
        <h2 className="mb-3 font-display text-xl">Email outbox</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(["PENDING", "PROCESSING", "SENT", "FAILED", "DEAD"] as const).map((s) => (
            <div key={s} className="rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">{s.toLowerCase()}</div>
              <div className={`mt-1 font-mono text-2xl ${s === "DEAD" && counts[s] ? "text-[var(--marquee)]" : "text-[var(--ink)]"}`}>{counts[s] ?? 0}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 overflow-hidden rounded-[10px] border border-[var(--line)]">
          {problems.length === 0 ? (
            <EmptyState title="No failed or dead-lettered emails">The outbox is healthy.</EmptyState>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[var(--paper-2)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Attempts</th>
                  <th className="px-4 py-3 font-medium">Last error</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {problems.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs">{p.type}</td>
                    <td className="px-4 py-3">
                      <Badge tone={p.status === "DEAD" ? "red" : "gold"}>{p.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{p.attempts}/{p.maxAttempts}</td>
                    <td className="px-4 py-3 max-w-xs truncate text-xs text-[var(--muted)]">{p.lastError}</td>
                    <td className="px-4 py-3 text-right">
                      <RetryButton id={p.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-3 font-display text-xl">Venues</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {venues.map((v) => (
            <div key={v.id} className="rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] p-4">
              <div className="font-medium">{v.name}</div>
              <div className="text-xs text-[var(--muted)]">{v.city}</div>
              <div className="mt-2 flex gap-3 font-mono text-xs text-[var(--muted)]">
                <span>{v._count.layouts} layout</span>
                <span>{v._count.categories} cats</span>
                <span>{v._count.shows} shows</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
