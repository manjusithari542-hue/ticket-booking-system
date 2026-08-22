import { ok, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { formatMoney } from "@/lib/money";
import { getBookingForViewer } from "@/server/bookings/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/bookings/:id — booking detail (owner, the show's organiser, or admin).
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const b = await getBookingForViewer(id, user);
  return ok({
    id: b.id,
    bookingRef: b.bookingRef,
    status: b.status,
    source: b.source,
    show: {
      id: b.show.id,
      title: b.show.title,
      startsAt: b.show.startsAt.toISOString(),
      venue: { name: b.show.venue.name, city: b.show.venue.city, timezone: b.show.venue.timezone },
    },
    holder: { name: b.user.name },
    seats: b.seats.map((s) => ({
      label: s.seatLabel,
      category: s.showSeat.category.name,
      priceMinor: s.priceMinor,
      priceLabel: formatMoney(s.priceMinor, b.currency),
    })),
    totalMinor: b.totalMinor,
    totalLabel: formatMoney(b.totalMinor, b.currency),
    currency: b.currency,
    createdAt: b.createdAt.toISOString(),
    scannedAt: b.scannedAt ? b.scannedAt.toISOString() : null,
  });
});
