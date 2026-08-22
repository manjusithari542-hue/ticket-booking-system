import { Prisma, criticalTx, prisma, translatePgError } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { env } from "@/lib/env";
import { addSeconds } from "@/lib/time";
import { randomToken } from "@/lib/ids";
import { requestHash } from "@/lib/idempotency";
import { getCorrelationId, log } from "@/lib/logger";
import { publishShow } from "@/server/realtime/bus";
import { recordSeatEvents } from "@/server/realtime/seat-events";

type LockedSeat = {
  id: string;
  seatId: string;
  status: "AVAILABLE" | "HELD" | "BOOKED";
  heldUntil: Date | null;
  priceMinor: number;
  currency: "INR" | "USD";
  rowLabel: string;
  seatNumber: number;
};

export type HoldResult = {
  holdToken: string;
  showId: string;
  expiresAt: string;
  ttlSeconds: number;
  seats: { showSeatId: string; seatId: string; label: string; priceMinor: number; currency: string }[];
  totalMinor: number;
  replayed?: boolean;
};

/**
 * Place an all-or-nothing hold on a set of seats.
 *
 * The three senior moves, all here:
 *   1. Sort the seat IDs (ascending) BEFORE locking. Every hold/booking
 *      transaction issues the identical `ORDER BY "seatId" ASC ... FOR UPDATE`,
 *      so locks are always acquired in the same order and a lock *cycle* — the
 *      only way two transactions deadlock — cannot form. This one line is why
 *      the multi-seat proof reports zero 40P01s.
 *   2. One `SELECT ... FOR UPDATE` over the whole sorted set inside one
 *      transaction. Verify every seat is still claimable, then claim them
 *      together. Any single unavailable seat rolls back all of them.
 *   3. "Claimable" treats an expired HELD as free (heldUntil <= now), so the TTL
 *      is effective the instant it passes without waiting for the reaper.
 */
export async function createHold(input: {
  userId: string;
  showId: string;
  seatIds: string[];
  ttlSeconds?: number;
  idempotencyKey?: string | null;
}): Promise<HoldResult> {
  const ttl = input.ttlSeconds ?? env.HOLD_TTL_SECONDS;
  const seatIds = [...new Set(input.seatIds)].sort(); // deterministic lock order
  const idemKey = input.idempotencyKey ?? null;
  const hash = requestHash({ showId: input.showId, seatIds });

  // Idempotency fast path: a replayed key with the same payload returns the
  // original result; the same key with a different payload is a 409.
  if (idemKey) {
    const existing = await prisma.idempotencyKey.findUnique({
      where: { userId_scope_key: { userId: input.userId, scope: "hold", key: idemKey } },
    });
    if (existing) {
      if (existing.requestHash !== hash) throw Errors.idempotencyReused();
      return { ...(existing.responseBody as unknown as HoldResult), replayed: true };
    }
  }

  const show = await prisma.show.findUnique({
    where: { id: input.showId },
    select: { id: true, status: true, startsAt: true },
  });
  if (!show) throw Errors.notFound("Show not found");
  if (show.status !== "PUBLISHED") throw Errors.conflict("This show is not open for booking");
  if (show.startsAt.getTime() <= Date.now()) throw Errors.showStarted();

  const token = randomToken();
  const expiresAt = addSeconds(new Date(), ttl);

  try {
    const result = await criticalTx(async (tx) => {
      const locked = await tx.$queryRaw<LockedSeat[]>(Prisma.sql`
        SELECT ss.id, ss."seatId", ss.status::text AS status, ss."heldUntil",
               ss."priceMinor", ss.currency::text AS currency,
               s."rowLabel", s."seatNumber"
        FROM "ShowSeat" ss
        JOIN "Seat" s ON s.id = ss."seatId"
        WHERE ss."showId" = ${input.showId}
          AND ss."seatId" IN (${Prisma.join(seatIds)})
        ORDER BY ss."seatId" ASC
        FOR UPDATE OF ss
      `);

      if (locked.length !== seatIds.length) {
        throw Errors.validation("One or more seats do not belong to this show");
      }

      const nowMs = Date.now();
      const unavailable = locked.filter(
        (s) =>
          s.status === "BOOKED" ||
          (s.status === "HELD" && s.heldUntil !== null && s.heldUntil.getTime() > nowMs),
      );
      if (unavailable.length > 0) {
        throw Errors.seatsTaken(
          unavailable.map((s) => ({ seatId: s.seatId, label: `${s.rowLabel}${s.seatNumber}` })),
        );
      }

      await tx.showSeat.updateMany({
        where: { id: { in: locked.map((s) => s.id) } },
        data: {
          status: "HELD",
          heldByUserId: input.userId,
          heldUntil: expiresAt,
          holdToken: token,
          holdExtendedAt: null,
          reservedForEntryId: null,
        },
      });

      await recordSeatEvents(
        tx,
        locked.map((s) => ({ showId: input.showId, seatId: s.seatId, status: "HELD" as const })),
      );

      const seats = locked.map((s) => ({
        showSeatId: s.id,
        seatId: s.seatId,
        label: `${s.rowLabel}${s.seatNumber}`,
        priceMinor: s.priceMinor,
        currency: s.currency,
      }));
      const totalMinor = seats.reduce((sum, s) => sum + s.priceMinor, 0);
      const response: HoldResult = {
        holdToken: token,
        showId: input.showId,
        expiresAt: expiresAt.toISOString(),
        ttlSeconds: ttl,
        seats,
        totalMinor,
      };

      if (idemKey) {
        // Commit the idempotency record atomically with the hold. A concurrent
        // duplicate key rolls the whole transaction back (no hold created) and
        // is replayed in the catch below.
        await tx.idempotencyKey.create({
          data: {
            userId: input.userId,
            scope: "hold",
            key: idemKey,
            requestHash: hash,
            responseCode: 201,
            responseBody: response as unknown as Prisma.InputJsonValue,
          },
        });
      }

      return response;
    });

    publishShow(input.showId);
    log.info("hold_created", { showId: input.showId, seats: seatIds.length, ttl });
    return result;
  } catch (err) {
    if (idemKey && isUniqueViolation(err)) {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { userId_scope_key: { userId: input.userId, scope: "hold", key: idemKey } },
      });
      if (existing) return { ...(existing.responseBody as unknown as HoldResult), replayed: true };
    }
    throw normalize(err);
  }
}

/** Explicit release (checkout abandoned / cancel). Idempotent: releasing an
 * already-expired hold is a no-op success. Only the holder can release. */
export async function releaseHold(input: {
  userId: string;
  token: string;
}): Promise<{ released: string[]; showId: string | null }> {
  const res = await criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; showId: string; seatId: string; heldByUserId: string | null }[]
    >(Prisma.sql`
      SELECT ss.id, ss."showId", ss."seatId", ss."heldByUserId"
      FROM "ShowSeat" ss
      WHERE ss."holdToken" = ${input.token} AND ss.status = 'HELD'
      ORDER BY ss."seatId" ASC
      FOR UPDATE OF ss
    `);
    if (rows.length === 0) return { released: [], showId: null };
    if (rows.some((r) => r.heldByUserId !== input.userId)) throw Errors.notHolder();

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
    return { released: rows.map((r) => r.seatId), showId: rows[0]!.showId };
  }).catch((err) => {
    throw normalize(err);
  });

  if (res.showId) {
    publishShow(res.showId);
    log.info("hold_released", { showId: res.showId, seats: res.released.length });
  }
  return res;
}

/** Extend a hold once, only by the holder. Logged to the audit trail. */
export async function extendHold(input: {
  userId: string;
  token: string;
  ttlSeconds?: number;
}): Promise<{ expiresAt: string; ttlSeconds: number }> {
  const ttl = input.ttlSeconds ?? env.HOLD_TTL_SECONDS;
  const res = await criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      {
        id: string;
        showId: string;
        seatId: string;
        heldByUserId: string | null;
        heldUntil: Date | null;
        holdExtendedAt: Date | null;
      }[]
    >(Prisma.sql`
      SELECT ss.id, ss."showId", ss."seatId", ss."heldByUserId", ss."heldUntil", ss."holdExtendedAt"
      FROM "ShowSeat" ss
      WHERE ss."holdToken" = ${input.token} AND ss.status = 'HELD'
      ORDER BY ss."seatId" ASC
      FOR UPDATE OF ss
    `);
    if (rows.length === 0) throw Errors.holdNotFound();
    if (rows.some((r) => r.heldByUserId !== input.userId)) throw Errors.notHolder();
    const nowMs = Date.now();
    if (rows.some((r) => r.heldUntil !== null && r.heldUntil.getTime() <= nowMs)) {
      throw Errors.holdExpired();
    }
    if (rows.some((r) => r.holdExtendedAt !== null)) throw Errors.holdAlreadyExtended();

    const expiresAt = addSeconds(new Date(), ttl);
    await tx.showSeat.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { heldUntil: expiresAt, holdExtendedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: input.userId,
        action: "hold.extend",
        entityType: "Hold",
        entityId: input.token,
        metadata: { seats: rows.map((r) => r.seatId), newExpiresAt: expiresAt.toISOString() },
        correlationId: getCorrelationId() ?? null,
      },
    });
    return { expiresAt: expiresAt.toISOString() };
  }).catch((err) => {
    throw normalize(err);
  });

  return { expiresAt: res.expiresAt, ttlSeconds: ttl };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

function normalize(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const translated = translatePgError(err);
  if (translated) return translated;
  log.error("hold_service_error", { message: err instanceof Error ? err.message : String(err) });
  return Errors.internal();
}
