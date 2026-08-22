import { Prisma, criticalTx, prisma, translatePgError } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { bookingRef as genBookingRef } from "@/lib/ids";
import { log } from "@/lib/logger";
import { formatMoney } from "@/lib/money";
import { publishShow } from "@/server/realtime/bus";
import { recordSeatEvents } from "@/server/realtime/seat-events";
import { enqueueOutbox } from "@/server/outbox/enqueue";

/** Read-only offer details for the acceptance screen. */
export async function getOffer(token: string, viewerUserId: string) {
  const entry = await prisma.waitlistEntry.findUnique({
    where: { offerToken: token },
    include: {
      user: { select: { id: true } },
      category: true,
      show: { include: { venue: true } },
    },
  });
  if (!entry || !entry.offeredShowSeatId) throw Errors.offerInvalid();
  if (entry.user.id !== viewerUserId) throw Errors.forbidden();

  const seat = await prisma.showSeat.findUnique({
    where: { id: entry.offeredShowSeatId },
    include: { seat: true },
  });
  if (!seat) throw Errors.offerInvalid();

  const expired = !entry.offerExpiresAt || entry.offerExpiresAt.getTime() <= Date.now();
  return {
    token,
    status: entry.status,
    expired,
    expiresAt: entry.offerExpiresAt?.toISOString() ?? null,
    seatLabel: `${seat.seat.rowLabel}${seat.seat.seatNumber}`,
    categoryName: entry.category.name,
    priceMinor: seat.priceMinor,
    priceLabel: formatMoney(seat.priceMinor, seat.currency),
    show: {
      id: entry.show.id,
      title: entry.show.title,
      startsAt: entry.show.startsAt.toISOString(),
      venue: { name: entry.show.venue.name, city: entry.show.venue.city, timezone: entry.show.venue.timezone },
    },
  };
}

/**
 * Accept a time-limited offer and convert it into a booking.
 *
 * The offer token is validated INSIDE the claiming transaction, after locking the
 * entry row: if the expiry sweep already flipped this entry to EXPIRED, we see a
 * non-OFFERED status and lose; if we lock first, we convert and the sweep later
 * sees CONVERTED and skips. Exactly one outcome wins even at the same millisecond.
 */
export async function acceptOffer(input: {
  userId: string;
  token: string;
}): Promise<{ bookingId: string; bookingRef: string; showId: string; totalMinor: number }> {
  const result = await criticalTx(async (tx) => {
    const entryRows = await tx.$queryRaw<
      {
        id: string;
        userId: string;
        showId: string;
        categoryId: string;
        status: string;
        offeredShowSeatId: string | null;
        offerExpiresAt: Date | null;
      }[]
    >(Prisma.sql`
      SELECT id, "userId", "showId", "categoryId", status::text AS status,
             "offeredShowSeatId", "offerExpiresAt"
      FROM "WaitlistEntry" WHERE "offerToken" = ${input.token}
      FOR UPDATE
    `);
    const entry = entryRows[0];
    if (!entry || !entry.offeredShowSeatId) throw Errors.offerInvalid();
    if (entry.userId !== input.userId) throw Errors.forbidden();
    if (entry.status !== "OFFERED") throw Errors.offerAlreadyResolved();
    if (!entry.offerExpiresAt || entry.offerExpiresAt.getTime() <= Date.now()) {
      throw Errors.offerExpired();
    }

    // Rule (enforced here, one place): a user may sit on the waitlist AND hold a
    // seat, but cannot convert both. If they hold a live checkout hold in this
    // same (show, category), they must resolve it before accepting the offer.
    const conflicting = await tx.$queryRaw<{ c: number }[]>(Prisma.sql`
      SELECT count(*)::int AS c FROM "ShowSeat"
      WHERE "showId" = ${entry.showId} AND "categoryId" = ${entry.categoryId}
        AND status = 'HELD' AND "heldUntil" > now()
        AND "heldByUserId" = ${input.userId} AND "reservedForEntryId" IS NULL
    `);
    if ((conflicting[0]?.c ?? 0) > 0) {
      throw Errors.conflict("Finish or release your current hold before accepting this offer");
    }

    const seatRows = await tx.$queryRaw<
      { id: string; seatId: string; priceMinor: number; currency: "INR" | "USD"; rowLabel: string; seatNumber: number; heldUntil: Date | null }[]
    >(Prisma.sql`
      SELECT ss.id, ss."seatId", ss."priceMinor", ss.currency::text AS currency,
             s."rowLabel", s."seatNumber", ss."heldUntil"
      FROM "ShowSeat" ss JOIN "Seat" s ON s.id = ss."seatId"
      WHERE ss.id = ${entry.offeredShowSeatId} AND ss."reservedForEntryId" = ${entry.id}
      FOR UPDATE OF ss
    `);
    const seat = seatRows[0];
    if (!seat) throw Errors.offerInvalid();
    if (seat.heldUntil !== null && seat.heldUntil.getTime() <= Date.now()) throw Errors.offerExpired();

    const show = await tx.show.findUniqueOrThrow({
      where: { id: entry.showId },
      select: { startsAt: true },
    });
    if (show.startsAt.getTime() <= Date.now()) throw Errors.showStarted();

    const ref = genBookingRef();
    const booking = await tx.booking.create({
      data: {
        bookingRef: ref,
        userId: input.userId,
        showId: entry.showId,
        status: "CONFIRMED",
        source: "WAITLIST_OFFER",
        totalMinor: seat.priceMinor,
        currency: seat.currency,
        seats: {
          create: [{ showSeatId: seat.id, priceMinor: seat.priceMinor, seatLabel: `${seat.rowLabel}${seat.seatNumber}` }],
        },
      },
    });

    await tx.showSeat.update({
      where: { id: seat.id },
      data: {
        status: "BOOKED",
        heldByUserId: null,
        heldUntil: null,
        holdToken: null,
        holdExtendedAt: null,
        reservedForEntryId: null,
      },
    });
    await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: "CONVERTED", offerToken: null } });
    await recordSeatEvents(tx, [{ showId: entry.showId, seatId: seat.seatId, status: "BOOKED" }]);
    await enqueueOutbox(tx, {
      type: "booking.confirmed",
      payload: { bookingId: booking.id },
      dedupeKey: `booking.confirmed:${booking.id}`,
    });

    return { bookingId: booking.id, bookingRef: ref, showId: entry.showId, totalMinor: seat.priceMinor };
  }).catch((err) => {
    if (err instanceof AppError) throw err;
    throw translatePgError(err) ?? Errors.internal();
  });

  publishShow(result.showId);
  log.info("offer_accepted", { bookingId: result.bookingId, showId: result.showId });
  return result;
}
