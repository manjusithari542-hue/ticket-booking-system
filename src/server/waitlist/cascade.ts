import { Prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { randomToken } from "@/lib/ids";
import { getCorrelationId } from "@/lib/logger";
import { addSeconds } from "@/lib/time";
import { enqueueOutbox } from "@/server/outbox/enqueue";
import { recordSeatEvents } from "@/server/realtime/seat-events";

export type FreedSeat = { id: string; seatId: string; categoryId: string; priceMinor: number };

/**
 * The heart of the cascade. Offer one freed seat to the head of its category's
 * FIFO queue, or return it to general availability if the queue is empty.
 *
 *  • The head is claimed with `FOR UPDATE SKIP LOCKED`, so two simultaneous
 *    cancellations offer two DIFFERENT seats to two DIFFERENT people instead of
 *    fighting over one entry.
 *  • The seat is reserved AGAINST that specific entry (reservedForEntryId), held
 *    with an offer TTL, so nobody else can buy it during the offer window. An
 *    offer that doesn't hold the seat is not an offer.
 *  • The offer email is enqueued in the SAME transaction.
 *  • If the show has already started, we never offer — the seat just frees.
 *
 * Called from both the cancellation cascade and the offer-expiry cascade, so the
 * "walk to the next person" behaviour is defined in exactly one place.
 */
export async function offerSeatToWaitlistHead(
  tx: Prisma.TransactionClient,
  params: { showId: string; seat: FreedSeat },
): Promise<{ offered: boolean; entryId?: string }> {
  const { showId, seat } = params;
  const show = await tx.show.findUniqueOrThrow({ where: { id: showId }, select: { startsAt: true } });
  const started = show.startsAt.getTime() <= Date.now();

  if (!started) {
    const heads = await tx.$queryRaw<{ id: string; userId: string }[]>(Prisma.sql`
      SELECT id, "userId" FROM "WaitlistEntry"
      WHERE "showId" = ${showId} AND "categoryId" = ${seat.categoryId} AND status = 'WAITING'
      ORDER BY "createdAt" ASC, id ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `);
    const head = heads[0];
    if (head) {
      const offerToken = randomToken();
      const offerExpiresAt = addSeconds(new Date(), env.OFFER_TTL_SECONDS);
      await tx.showSeat.update({
        where: { id: seat.id },
        data: {
          status: "HELD",
          heldByUserId: head.userId,
          heldUntil: offerExpiresAt,
          holdToken: null,
          holdExtendedAt: null,
          reservedForEntryId: head.id,
        },
      });
      await tx.waitlistEntry.update({
        where: { id: head.id },
        data: { status: "OFFERED", offeredShowSeatId: seat.id, offerToken, offerExpiresAt },
      });
      await recordSeatEvents(tx, [{ showId, seatId: seat.seatId, status: "HELD" }]);
      await enqueueOutbox(tx, {
        type: "waitlist.offer",
        payload: { entryId: head.id },
        dedupeKey: `waitlist.offer:${head.id}:${offerToken}`,
      });
      await tx.auditLog.create({
        data: {
          action: "offer.created",
          entityType: "WaitlistEntry",
          entityId: head.id,
          metadata: { seatId: seat.seatId, offerExpiresAt: offerExpiresAt.toISOString() },
          correlationId: getCorrelationId() ?? null,
        },
      });
      return { offered: true, entryId: head.id };
    }
  }

  // Queue empty (or show started): return the seat to general availability.
  await tx.showSeat.update({
    where: { id: seat.id },
    data: {
      status: "AVAILABLE",
      heldByUserId: null,
      heldUntil: null,
      holdToken: null,
      holdExtendedAt: null,
      reservedForEntryId: null,
    },
  });
  await recordSeatEvents(tx, [{ showId, seatId: seat.seatId, status: "AVAILABLE" }]);
  return { offered: false };
}
