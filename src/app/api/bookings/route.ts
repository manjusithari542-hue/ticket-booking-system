import { created, ok, parseBody, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { createBookingSchema } from "@/lib/schemas";
import { createBooking, listBookingsForUser } from "@/server/bookings/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/bookings — convert a hold (by token) into a confirmed booking.
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const body = await parseBody(req, createBookingSchema);
  const idempotencyKey = req.headers.get("Idempotency-Key");
  const result = await createBooking({ userId: user.id, holdToken: body.holdToken, idempotencyKey });
  return created(result);
});

// GET /api/bookings — the signed-in user's booking history.
export const GET = route(async () => {
  const user = await requireUser();
  const bookings = await listBookingsForUser(user.id);
  return ok({
    bookings: bookings.map((b) => ({
      id: b.id,
      bookingRef: b.bookingRef,
      status: b.status,
      showTitle: b.show.title,
      venueName: b.show.venue.name,
      startsAt: b.show.startsAt.toISOString(),
      seatLabels: b.seats.map((s) => s.seatLabel),
      totalMinor: b.totalMinor,
      currency: b.currency,
      createdAt: b.createdAt.toISOString(),
      scannedAt: b.scannedAt ? b.scannedAt.toISOString() : null,
    })),
  });
});
