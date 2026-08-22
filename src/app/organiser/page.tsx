import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { sumMinor } from "@/lib/money";
import { Badge, ButtonLink, EmptyState, Eyebrow } from "@/components/ui";
import { listOrganiserShows } from "@/server/organiser/queries";

export const dynamic = "force-dynamic";

export default async function OrganiserPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/organiser");
  if (user.role !== "ORGANISER" && user.role !== "ADMIN") redirect("/");

  const isAdmin = user.role === "ADMIN";
  const shows = await listOrganiserShows(isAdmin ? undefined : user.id);
  const totalRevenue = sumMinor(shows.map((s) => s.revenueMinor));

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex items-end justify-between">
        <div>
          <Eyebrow>{isAdmin ? "All events" : "Organiser"}</Eyebrow>
          <h1 className="mt-2 font-display text-3xl text-[var(--ink)]">Booking summary & revenue</h1>
        </div>
        <ButtonLink href="/organiser/shows/new">Create show</ButtonLink>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Events" value={String(shows.length)} />
        <Stat label="Tickets sold" value={String(shows.reduce((a, s) => a + s.sold, 0))} />
        <Stat label="Gross revenue" value={formatMoney(totalRevenue, "INR")} />
      </div>

      <div className="mt-8 overflow-hidden rounded-[10px] border border-[var(--line)]">
        {shows.length === 0 ? (
          <EmptyState title="No events yet">Create your first show to start selling seats.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-[var(--paper-2)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 text-right font-medium">Sold</th>
                <th className="px-4 py-3 text-right font-medium">Bookings</th>
                <th className="px-4 py-3 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {shows.map((s) => {
                const pct = s.capacity ? Math.round((s.sold / s.capacity) * 100) : 0;
                return (
                  <tr key={s.id} className="hover:bg-[var(--paper-2)]">
                    <td className="px-4 py-3">
                      <Link href={`/shows/${s.id}`} className="font-medium text-[var(--ink)] hover:underline">
                        {s.title}
                      </Link>
                      <div className="text-xs text-[var(--muted)]">{s.venueName}</div>
                    </td>
                    <td className="px-4 py-3 text-[var(--muted)]">{formatInZone(new Date(s.startsAt), "Asia/Kolkata")}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="font-mono">{s.sold}/{s.capacity}</span>
                      <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-[var(--line)]">
                        <div className="h-full rounded-full bg-[var(--gild)]" style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{s.bookings}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{formatMoney(s.revenueMinor, s.currency as "INR")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] p-4">
      <div className="text-xs uppercase tracking-wide text-[var(--muted)]">{label}</div>
      <div className="mt-1 font-mono text-2xl text-[var(--ink)]">{value}</div>
    </div>
  );
}
