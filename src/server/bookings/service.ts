import { Prisma, criticalTx, prisma, translatePgError } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { bookingRef as genBookingRef } from "@/lib/ids";
import { requestHash } from "@/lib/idempotency";
import { log } from "@/lib/logger";
import { sumMinor } from "@/lib/money";
import { publishShow } from "@/server/realtime/bus";
import { recordSeatEvents } from "@/server/realtime/seat-events";
import { enqueueOutbox } from "@/server/outbox/enqueue";
import { reallocateOrRelease } from "@/server/waitlist/reallocate";

type HeldSeat = {
  id: string;
  seatId: string;
  categoryId: string;
  priceMinor: number;
  currency: "INR" | "USD";
  showId: string;
  heldByUserId: string | null;
  heldUntil: Date | null;
  rowLabel: string;
  seatNumber: number;
};

export type BookingResult = {
  bookingId: string;
  bookingRef: string;
  showId: string;
  status: "CONFIRMED";
  totalMinor: number;
  currency: string;
  seats: { label: string; priceMinor: number }[];
  replayed?: boolean;
};

/**
 * Convert a hold into a confirmed booking. The seats are re-locked and re-checked
 * inside the transaction (the hold could have expired the microsecond before), the
 * booking + booking seats + BOOKED status all commit together, and the confirmation
 * email is written to the outbox in the SAME transaction — never sent inline.
 */
export async function createBooking(input: {
  userId: string;
  holdToken: string;
  idempotencyKey?: string | null;
}): Promise<BookingResult> {
  const idemKey = input.idempotencyKey ?? null;
  const hash = requestHash({ holdToken: input.holdToken });

  if (idemKey) {
    const existing = await prisma.idempotencyKey.findUnique({
      where: { userId_scope_key: { userId: input.userId, scope: "booking", key: idemKey } },
    });
    if (existing) {
      if (existing.requestHash !== hash) throw Errors.idempotencyReused();
      return { ...(existing.responseBody as unknown as BookingResult), replayed: true };
    }
  }

  try {
    const result = await criticalTx(async (tx) => {
      const held = await tx.$queryRaw<HeldSeat[]>(Prisma.sql`
        SELECT ss.id, ss."seatId", ss."categoryId", ss."priceMinor", ss.currency::text AS currency,
               ss."showId", ss."heldByUserId", ss."heldUntil", s."rowLabel", s."seatNumber"
        FROM "ShowSeat" ss
        JOIN "Seat" s ON s.id = ss."seatId"
        WHERE ss."holdToken" = ${input.holdToken} AND ss.status = 'HELD'
        ORDER BY ss."seatId" ASC
        FOR UPDATE OF ss
      `);

      if (held.length === 0) throw Errors.holdExpired("This hold has expired or was already used");
      if (held.some((s) => s.heldByUserId !== input.userId)) throw Errors.notHolder();
      const nowMs = Date.now();
      if (held.some((s) => s.heldUntil !== null && s.heldUntil.getTime() <= nowMs)) {
        throw Errors.holdExpired();
      }

      const showId = held[0]!.showId;
      const show = await tx.show.findUniqueOrThrow({
        where: { id: showId },
        select: { startsAt: true, status: true },
      });
      if (show.startsAt.getTime() <= nowMs) throw Errors.showStarted();

      const totalMinor = sumMinor(held.map((s) => s.priceMinor));
      const currency = held[0]!.currency;
      const ref = genBookingRef();

      const booking = await tx.booking.create({
        data: {
          bookingRef: ref,
          userId: input.userId,
          showId,
          status: "CONFIRMED",
          source: "DIRECT",
          totalMinor,
          currency,
          seats: {
            create: held.map((s) => ({
              showSeatId: s.id,
              priceMinor: s.priceMinor,
              seatLabel: `${s.rowLabel}${s.seatNumber}`,
            })),
          },
        },
      });

      await tx.showSeat.updateMany({
        where: { id: { in: held.map((s) => s.id) } },
        data: {
          status: "BOOKED",
          heldByUserId: null,
          heldUntil: null,
          holdToken: null,
          holdExtendedAt: null,
          reservedForEntryId: null,
        },
      });
      await recordSeatEvents(
        tx,
        held.map((s) => ({ showId, seatId: s.seatId, status: "BOOKED" as const })),
      );

      // Confirmation email — committed with the booking, drained by the worker.
      await enqueueOutbox(tx, {
        type: "booking.confirmed",
        payload: { bookingId: booking.id },
        dedupeKey: `booking.confirmed:${booking.id}`,
      });

      const response: BookingResult = {
        bookingId: booking.id,
        bookingRef: ref,
        showId,
        status: "CONFIRMED",
        totalMinor,
        currency,
        seats: held.map((s) => ({ label: `${s.rowLabel}${s.seatNumber}`, priceMinor: s.priceMinor })),
      };

      if (idemKey) {
        await tx.idempotencyKey.create({
          data: {
            userId: input.userId,
            scope: "booking",
            key: idemKey,
            requestHash: hash,
            responseCode: 201,
            responseBody: response as unknown as Prisma.InputJsonValue,
          },
        });
      }
      return response;
    });

    publishShow(result.showId);
    log.info("booking_created", { bookingId: result.bookingId, showId: result.showId, seats: result.seats.length });
    return result;
  } catch (err) {
    if (idemKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { userId_scope_key: { userId: input.userId, scope: "booking", key: idemKey } },
      });
      if (existing) return { ...(existing.responseBody as unknown as BookingResult), replayed: true };
    }
    if (err instanceof AppError) throw err;
    throw translatePgError(err) ?? Errors.internal();
  }
}

/**
 * Cancel a booking: release its seats and (Phase 4) offer them to the waitlist.
 * Only the booking's owner may cancel — a customer cancelling another customer's
 * booking gets 403.
 */
export async function cancelBooking(input: {
  userId: string;
  bookingId: string;
}): Promise<{ bookingId: string; releasedSeatIds: string[]; showId: string }> {
  const result = await criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; userId: string; showId: string; status: string }[]
    >(Prisma.sql`
      SELECT id, "userId", "showId", status::text AS status
      FROM "Booking" WHERE id = ${input.bookingId}
      FOR UPDATE
    `);
    const booking = rows[0];
    if (!booking) throw Errors.notFound("Booking not found");
    if (booking.userId !== input.userId) throw Errors.forbidden("You can only cancel your own booking");
    if (booking.status === "CANCELLED") throw Errors.conflict("This booking is already cancelled");

    const show = await tx.show.findUniqueOrThrow({
      where: { id: booking.showId },
      select: { startsAt: true },
    });
    if (show.startsAt.getTime() <= Date.now()) throw Errors.showStarted("Cannot cancel after the show has started");

    // Lock the booked seats deterministically.
    const seats = await tx.$queryRaw<
      { id: string; seatId: string; categoryId: string; priceMinor: number }[]
    >(Prisma.sql`
      SELECT ss.id, ss."seatId", ss."categoryId", ss."priceMinor"
      FROM "ShowSeat" ss
      JOIN "BookingSeat" bs ON bs."showSeatId" = ss.id
      WHERE bs."bookingId" = ${input.bookingId}
      ORDER BY ss."seatId" ASC
      FOR UPDATE OF ss
    `);

    await tx.booking.update({
      where: { id: input.bookingId },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });

    // Release, or (Phase 4) offer to the waitlist — behind one seam.
    await reallocateOrRelease(tx, { showId: booking.showId, seats });

    return { bookingId: input.bookingId, releasedSeatIds: seats.map((s) => s.seatId), showId: booking.showId };
  }).catch((err) => {
    if (err instanceof AppError) throw err;
    throw translatePgError(err) ?? Errors.internal();
  });

  publishShow(result.showId);
  log.info("booking_cancelled", { bookingId: result.bookingId, released: result.releasedSeatIds.length });
  return result;
}

export async function getBookingForViewer(bookingId: string, viewer: { id: string; role: string }) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      show: { include: { venue: true } },
      seats: { include: { showSeat: { include: { category: true, seat: true } } } },
    },
  });
  if (!booking) throw Errors.notFound("Booking not found");
  const isOwner = booking.userId === viewer.id;
  const isOrganiser = viewer.role === "ORGANISER" && booking.show.organiserId === viewer.id;
  const isAdmin = viewer.role === "ADMIN";
  if (!isOwner && !isOrganiser && !isAdmin) throw Errors.forbidden();
  return booking;
}

export async function listBookingsForUser(userId: string) {
  return prisma.booking.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: {
      show: { include: { venue: true } },
      seats: { select: { seatLabel: true } },
    },
  });
}
