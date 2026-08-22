import { Prisma, criticalTx, prisma } from "@/lib/db";
import { getCorrelationId, log } from "@/lib/logger";
import { publishShow } from "@/server/realtime/bus";
import { offerSeatToWaitlistHead } from "@/server/waitlist/cascade";

/**
 * Sweep expired waitlist offers and cascade each to the next person in line.
 *
 * Idempotent: each entry is re-locked and its status re-checked inside the
 * transaction, so running the sweep twice can neither skip a person nor
 * double-offer a seat — if an offer was accepted in the meantime we see
 * CONVERTED and leave it alone.
 */
export async function expireOffersOnce(): Promise<number> {
  const due = await prisma.waitlistEntry.findMany({
    where: { status: "OFFERED", offerExpiresAt: { lte: new Date() } },
    select: { id: true },
    take: 200,
  });

  let processed = 0;
  for (const { id } of due) {
    const showId = await expireOne(id);
    if (showId) {
      publishShow(showId);
      processed += 1;
    }
  }
  if (processed > 0) log.info("offers_expired", { count: processed });
  return processed;
}

async function expireOne(entryId: string): Promise<string | null> {
  return criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; status: string; showId: string; offeredShowSeatId: string | null; offerExpiresAt: Date | null }[]
    >(Prisma.sql`
      SELECT id, status::text AS status, "showId", "offeredShowSeatId", "offerExpiresAt"
      FROM "WaitlistEntry" WHERE id = ${entryId}
      FOR UPDATE
    `);
    const entry = rows[0];
    // Someone converted or already expired it between the scan and the lock.
    if (!entry || entry.status !== "OFFERED") return null;
    if (entry.offerExpiresAt && entry.offerExpiresAt.getTime() > Date.now()) return null;

    await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: "EXPIRED", offerToken: null } });
    await tx.auditLog.create({
      data: {
        action: "offer.expired",
        entityType: "WaitlistEntry",
        entityId: entry.id,
        correlationId: getCorrelationId() ?? null,
      },
    });

    if (entry.offeredShowSeatId) {
      const seatRows = await tx.$queryRaw<
        { id: string; seatId: string; categoryId: string; priceMinor: number }[]
      >(Prisma.sql`
        SELECT ss.id, ss."seatId", ss."categoryId", ss."priceMinor"
        FROM "ShowSeat" ss
        WHERE ss.id = ${entry.offeredShowSeatId} AND ss."reservedForEntryId" = ${entry.id}
        FOR UPDATE OF ss
      `);
      const seat = seatRows[0];
      if (seat) {
        // Walk to the next person, or return the seat to general availability.
        await offerSeatToWaitlistHead(tx, { showId: entry.showId, seat });
      }
    }
    return entry.showId;
  });
}
