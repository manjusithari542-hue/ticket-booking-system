import { Prisma, prisma } from "@/lib/db";
import { log, newCorrelationId, withCorrelationId } from "@/lib/logger";
import { handleOutboxEvent } from "@/server/outbox/handlers";

/** Exponential backoff schedule from the brief: 1m, 5m, 25m, 2h, 12h. */
const BACKOFF_MS = [60_000, 5 * 60_000, 25 * 60_000, 2 * 3_600_000, 12 * 3_600_000];

function backoffWithJitter(attempts: number): number {
  const base = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!;
  const jitter = Math.floor(Math.random() * base * 0.2); // up to +20%
  return base + jitter;
}

// If a worker crashed mid-send, rows can be stuck PROCESSING. Reclaim them.
const STALE_PROCESSING_MS = 60_000;

export type OutboxRunResult = { processed: number; sent: number; failed: number; dead: number };

export async function runOutboxOnce(limit = 10): Promise<OutboxRunResult> {
  // Reclaim stale PROCESSING rows back to PENDING so they retry.
  await prisma.outboxEvent.updateMany({
    where: { status: "PROCESSING", updatedAt: { lt: new Date(Date.now() - STALE_PROCESSING_MS) } },
    data: { status: "PENDING" },
  });

  // Claim a batch atomically with SKIP LOCKED so multiple workers never collide.
  const claimedIds = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM "OutboxEvent"
      WHERE status IN ('PENDING','FAILED') AND "nextAttemptAt" <= now()
      ORDER BY "nextAttemptAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${limit}
    `);
    if (rows.length > 0) {
      await tx.outboxEvent.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { status: "PROCESSING" },
      });
    }
    return rows.map((r) => r.id);
  });

  let sent = 0;
  let failed = 0;
  let dead = 0;

  for (const id of claimedIds) {
    const event = await prisma.outboxEvent.findUnique({ where: { id } });
    if (!event) continue;

    // Idempotent dispatch: if we already have a provider message id, don't resend.
    if (event.providerMessageId) {
      await prisma.outboxEvent.update({ where: { id }, data: { status: "SENT" } });
      sent += 1;
      continue;
    }

    const attempts = event.attempts + 1;
    try {
      const result = await withCorrelationId(event.correlationId ?? newCorrelationId(), () =>
        handleOutboxEvent(event),
      );
      await prisma.outboxEvent.update({
        where: { id },
        data: { status: "SENT", providerMessageId: result.id, attempts, lastError: null },
      });
      sent += 1;
      log.info("outbox_sent", { id, type: event.type, providerMessageId: result.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempts >= event.maxAttempts) {
        await prisma.outboxEvent.update({
          where: { id },
          data: { status: "DEAD", attempts, lastError: message },
        });
        dead += 1;
        log.error("outbox_dead_letter", { id, type: event.type, attempts, error: message });
      } else {
        const delay = backoffWithJitter(attempts);
        await prisma.outboxEvent.update({
          where: { id },
          data: {
            status: "FAILED",
            attempts,
            lastError: message,
            nextAttemptAt: new Date(Date.now() + delay),
          },
        });
        failed += 1;
        log.warn("outbox_retry", { id, type: event.type, attempts, delayMs: delay, error: message });
      }
    }
  }

  return { processed: claimedIds.length, sent, failed, dead };
}
