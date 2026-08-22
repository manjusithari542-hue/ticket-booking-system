import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { ButtonLink, Eyebrow } from "@/components/ui";
import { getBookingForViewer } from "@/server/bookings/service";
import { generateQrDataUrl, ticketUrl } from "@/server/tickets/qr";
import { TicketStub } from "@/features/tickets/ticket-stub";
import { CancelBookingButton } from "@/features/tickets/cancel-booking-button";

export const dynamic = "force-dynamic";

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ justBooked?: string }>;
}) {
  const { id } = await params;
  const { justBooked } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/booking/${id}`);

  let b;
  try {
    b = await getBookingForViewer(id, user);
  } catch (err) {
    if (err instanceof AppError && (err.httpStatus === 404 || err.httpStatus === 403)) notFound();
    throw err;
  }

  const qrDataUrl = await generateQrDataUrl(ticketUrl(b.bookingRef));
  const isOwner = b.userId === user.id;
  const upcoming = b.show.startsAt.getTime() > Date.now();

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      {justBooked ? (
        <div className="mb-6 text-center">
          <Eyebrow>Booking confirmed</Eyebrow>
          <h1 className="mt-2 font-display text-3xl text-[var(--ink)]">You're in.</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">We've emailed your QR ticket. Present it at the door.</p>
        </div>
      ) : (
        <Link href="/account/tickets" className="mb-6 inline-block text-sm text-[var(--muted)] hover:text-[var(--ink)]">
          ← My tickets
        </Link>
      )}

      <TicketStub
        animate={!!justBooked}
        data={{
          bookingRef: b.bookingRef,
          showTitle: b.show.title,
          venueName: b.show.venue.name,
          city: b.show.venue.city,
          whenLabel: formatInZone(b.show.startsAt, b.show.venue.timezone, { dateStyle: "full", timeStyle: "short" }),
          seats: b.seats.map((s) => ({ label: s.seatLabel, category: s.showSeat.category.name })),
          totalLabel: formatMoney(b.totalMinor, b.currency),
          status: b.status as "CONFIRMED" | "CANCELLED",
          source: b.source as "DIRECT" | "WAITLIST_OFFER",
          qrDataUrl,
          scannedAt: b.scannedAt ? b.scannedAt.toISOString() : null,
        }}
      />

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <ButtonLink href="/account/tickets" variant="secondary">
          All my tickets
        </ButtonLink>
        <ButtonLink href="/" variant="ghost">
          Browse more shows
        </ButtonLink>
        {isOwner && b.status === "CONFIRMED" && upcoming ? <CancelBookingButton bookingId={b.id} /> : null}
      </div>
    </main>
  );
}
