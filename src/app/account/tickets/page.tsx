import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { Badge, ButtonLink, EmptyState, Eyebrow } from "@/components/ui";
import { listBookingsForUser } from "@/server/bookings/service";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/tickets");
  const bookings = await listBookingsForUser(user.id);

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Eyebrow>Your account</Eyebrow>
      <div className="mt-2 flex items-end justify-between">
        <h1 className="font-display text-3xl text-[var(--ink)]">My tickets</h1>
        <Link href="/account/waitlist" className="text-sm text-[var(--marquee)] hover:underline">
          Waitlist →
        </Link>
      </div>

      <div className="mt-6 space-y-3">
        {bookings.length === 0 ? (
          <EmptyState title="No bookings yet">
            When you book, your tickets show up here with a QR to scan at the door.{" "}
            <Link href="/" className="text-[var(--marquee)] underline">
              Browse shows
            </Link>
            .
          </EmptyState>
        ) : (
          bookings.map((b) => (
            <Link
              key={b.id}
              href={`/booking/${b.id}`}
              className="flex items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] p-4 transition-colors hover:border-[var(--marquee)]"
            >
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg text-[var(--ink)]">{b.show.title}</h3>
                  {b.status === "CANCELLED" ? (
                    <Badge tone="red">Cancelled</Badge>
                  ) : b.scannedAt ? (
                    <Badge tone="dim">Scanned</Badge>
                  ) : (
                    <Badge tone="green">Confirmed</Badge>
                  )}
                  {b.source === "WAITLIST_OFFER" ? <Badge tone="gold">Waitlist</Badge> : null}
                </div>
                <div className="mt-0.5 text-sm text-[var(--muted)]">
                  {b.show.venue.name} · {formatInZone(b.show.startsAt, b.show.venue.timezone)}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {b.seats.map((s) => (
                    <span key={s.seatLabel} className="font-mono text-xs text-[var(--ink)]">
                      {s.seatLabel}
                    </span>
                  ))}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm">{formatMoney(b.totalMinor, b.currency)}</div>
                <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">{b.bookingRef}</div>
              </div>
            </Link>
          ))
        )}
      </div>

      <div className="mt-8">
        <ButtonLink href="/" variant="secondary">
          Browse more shows
        </ButtonLink>
      </div>
    </main>
  );
}
