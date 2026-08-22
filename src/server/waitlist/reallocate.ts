import type { Prisma } from "@prisma/client";
import { recordSeatEvents } from "@/server/realtime/seat-events";

/**
 * Handle seats freed by a cancellation.
 *
 * Phase 3: plain release back to AVAILABLE.
 * Phase 4 REPLACES the body of this function with the waitlist offer cascade —
 * claiming the head of each category's queue with FOR UPDATE SKIP LOCKED and
 * reserving the seat against that entry. Keeping it behind this seam means
 * cancelBooking() never has to change.
 */
export type FreedSeat = { id: string; seatId: string; categoryId: string; priceMinor: number };

export async function reallocateOrRelease(
  tx: Prisma.TransactionClient,
  params: { showId: string; seats: FreedSeat[] },
): Promise<void> {
  const { showId, seats } = params;
  if (seats.length === 0) return;

  await tx.showSeat.updateMany({
    where: { id: { in: seats.map((s) => s.id) } },
    data: {
      status: "AVAILABLE",
      heldByUserId: null,
      heldUntil: null,
      holdToken: null,
      holdExtendedAt: null,
      reservedForEntryId: null,
    },
  });
  await recordSeatEvents(
    tx,
    seats.map((s) => ({ showId, seatId: s.seatId, status: "AVAILABLE" as const })),
  );
}
