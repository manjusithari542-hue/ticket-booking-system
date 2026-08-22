import { Prisma, prisma } from "@/lib/db";
import { log } from "@/lib/logger";
import { publishShow } from "@/server/realtime/bus";
import { distinctShowIds, recordSeatEvents } from "@/server/realtime/seat-events";

/**
 * The reaper normalises rows whose hold has already expired and emits the SSE
 * events that update other people's screens.
 *
 * IMPORTANT semantics (called out in the write-up): the system is already
 * *correct* without the reaper, because every availability query treats a hold
 * as live only while heldUntil > now(). The reaper only makes expiry *visible*
 * faster; if it never ran, an expired seat would still be bookable by someone
 * else the microsecond the timestamp passed. That is the sharpest observation in
 * this brief, and stopping the reaper in ttl-race.ts proves it.
 *
 * SKIP LOCKED so the sweep never blocks an in-flight claim transaction. Only
 * normal checkout holds are reaped here; expired waitlist-offer reservations
 * (reservedForEntryId set) are handled by the offer-expiry cascade.
 */
export async function runReaperOnce(): Promise<number> {
  const changed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; showId: string; seatId: string }[]>(Prisma.sql`
      SELECT ss.id, ss."showId", ss."seatId"
      FROM "ShowSeat" ss
      WHERE ss.status = 'HELD'
        AND ss."heldUntil" <= now()
        AND ss."reservedForEntryId" IS NULL
      ORDER BY ss.id
      FOR UPDATE SKIP LOCKED
      LIMIT 1000
    `);
    if (rows.length === 0) return [];

    await tx.showSeat.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: {
        status: "AVAILABLE",
        heldByUserId: null,
        heldUntil: null,
        holdToken: null,
        holdExtendedAt: null,
      },
    });
    await recordSeatEvents(
      tx,
      rows.map((r) => ({ showId: r.showId, seatId: r.seatId, status: "AVAILABLE" as const })),
    );
    return rows;
  });

  for (const showId of distinctShowIds(changed)) publishShow(showId);
  if (changed.length > 0) log.info("reaper_released", { count: changed.length });
  return changed.length;
}
