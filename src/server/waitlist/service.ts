import { Prisma, criticalTx, prisma, translatePgError } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { log } from "@/lib/logger";
import { publishShow } from "@/server/realtime/bus";
import { offerSeatToWaitlistHead } from "@/server/waitlist/cascade";

/** Effective available seats in a category (an expired HELD counts as free). */
async function effectiveAvailable(showId: string, categoryId: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ c: number }[]>(Prisma.sql`
    SELECT count(*)::int AS c FROM "ShowSeat"
    WHERE "showId" = ${showId} AND "categoryId" = ${categoryId}
      AND (status = 'AVAILABLE' OR (status = 'HELD' AND "heldUntil" <= now()))
  `);
  return rows[0]?.c ?? 0;
}

/**
 * Join the waitlist for a (show, category). FIFO, sold-out only, one active entry
 * per user (the partial unique index one_active_waitlist_per_user rejects a
 * second — a user cannot sit in the same queue twice).
 */
export async function joinWaitlist(input: {
  userId: string;
  showId: string;
  categoryId: string;
}): Promise<{ entryId: string; position: number; status: string }> {
  const show = await prisma.show.findUnique({
    where: { id: input.showId },
    select: { status: true, startsAt: true },
  });
  if (!show) throw Errors.notFound("Show not found");
  if (show.status !== "PUBLISHED") throw Errors.conflict("This show is not open");
  if (show.startsAt.getTime() <= Date.now()) throw Errors.showStarted();

  const price = await prisma.showCategoryPrice.findUnique({
    where: { showId_categoryId: { showId: input.showId, categoryId: input.categoryId } },
  });
  if (!price) throw Errors.validation("Unknown category for this show");

  if ((await effectiveAvailable(input.showId, input.categoryId)) > 0) {
    throw Errors.notSoldOut();
  }

  try {
    const entry = await prisma.$transaction(async (tx) => {
      const max = await tx.waitlistEntry.aggregate({
        where: { showId: input.showId, categoryId: input.categoryId, status: { in: ["WAITING", "OFFERED"] } },
        _max: { position: true },
      });
      const position = (max._max.position ?? 0) + 1;
      return tx.waitlistEntry.create({
        data: {
          showId: input.showId,
          categoryId: input.categoryId,
          userId: input.userId,
          position,
          status: "WAITING",
        },
      });
    });
    log.info("waitlist_joined", { showId: input.showId, categoryId: input.categoryId, position: entry.position });
    return { entryId: entry.id, position: entry.position, status: entry.status };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw Errors.alreadyWaitlisted();
    }
    throw err;
  }
}

/**
 * Withdraw from the waitlist. If the entry is holding a live offer, the reserved
 * seat is released and cascaded to the next person immediately.
 */
export async function withdrawWaitlist(input: {
  userId: string;
  entryId: string;
}): Promise<{ showId: string; cascaded: boolean }> {
  const result = await criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; userId: string; showId: string; status: string; offeredShowSeatId: string | null }[]
    >(Prisma.sql`
      SELECT id, "userId", "showId", status::text AS status, "offeredShowSeatId"
      FROM "WaitlistEntry" WHERE id = ${input.entryId}
      FOR UPDATE
    `);
    const entry = rows[0];
    if (!entry) throw Errors.notFound("Waitlist entry not found");
    if (entry.userId !== input.userId) throw Errors.forbidden();
    if (entry.status !== "WAITING" && entry.status !== "OFFERED") {
      throw Errors.conflict("This waitlist entry can no longer be withdrawn");
    }

    await tx.waitlistEntry.update({
      where: { id: entry.id },
      data: { status: "WITHDRAWN", offerToken: null },
    });

    let cascaded = false;
    if (entry.status === "OFFERED" && entry.offeredShowSeatId) {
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
        const r = await offerSeatToWaitlistHead(tx, { showId: entry.showId, seat });
        cascaded = r.offered;
      }
    }
    return { showId: entry.showId, cascaded };
  }).catch((err) => {
    if (err instanceof AppError) throw err;
    throw translatePgError(err) ?? Errors.internal();
  });

  publishShow(result.showId);
  log.info("waitlist_withdrawn", { showId: result.showId, cascaded: result.cascaded });
  return result;
}

export async function listUserWaitlist(userId: string) {
  return prisma.waitlistEntry.findMany({
    where: { userId, status: { in: ["WAITING", "OFFERED"] } },
    orderBy: { createdAt: "desc" },
    include: {
      show: { include: { venue: true } },
      category: true,
    },
  });
}
