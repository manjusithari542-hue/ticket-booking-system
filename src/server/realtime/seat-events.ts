import type { Prisma, SeatStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * The SSE change log. Every seat state transition appends a SeatEvent row whose
 * BigInt id is the monotonic version `v` broadcast to clients. Writing the event
 * inside the same transaction as the seat mutation keeps ordering and durability
 * correct; the in-process bus (bus.ts) is only a wakeup nudge.
 */
export type SeatChange = { showId: string; seatId: string; status: SeatStatus };

export async function recordSeatEvents(
  tx: Prisma.TransactionClient,
  changes: SeatChange[],
): Promise<void> {
  if (changes.length === 0) return;
  await tx.seatEvent.createMany({
    data: changes.map((c) => ({ showId: c.showId, seatId: c.seatId, status: c.status })),
  });
}

export function distinctShowIds(changes: { showId: string }[]): string[] {
  return [...new Set(changes.map((c) => c.showId))];
}

/** Current monotonic version for a show (max SeatEvent id, 0 if none). */
export async function currentVersion(showId: string): Promise<string> {
  const row = await prisma.seatEvent.aggregate({
    where: { showId },
    _max: { id: true },
  });
  return (row._max.id ?? 0n).toString();
}

/** Change rows since a client's last version, for SSE catch-up/replay. */
export async function eventsSince(showId: string, sinceVersion: bigint, limit = 500) {
  return prisma.seatEvent.findMany({
    where: { showId, id: { gt: sinceVersion } },
    orderBy: { id: "asc" },
    take: limit,
    select: { id: true, seatId: true, status: true },
  });
}
