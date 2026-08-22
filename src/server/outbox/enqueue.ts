import type { Prisma } from "@prisma/client";
import { getCorrelationId } from "@/lib/logger";

/**
 * Write an outbox event. Called INSIDE the same transaction as the state change
 * it accompanies (a booking row and its email event commit together, or not at
 * all), so there are no fire-and-forget side effects.
 *
 * `dedupeKey` is unique, so the same logical email can never be enqueued twice.
 */
export async function enqueueOutbox(
  tx: Prisma.TransactionClient,
  opts: { type: string; payload: Prisma.InputJsonValue; dedupeKey?: string },
): Promise<void> {
  await tx.outboxEvent.create({
    data: {
      type: opts.type,
      payload: opts.payload,
      dedupeKey: opts.dedupeKey ?? null,
      correlationId: getCorrelationId() ?? null,
    },
  });
}
