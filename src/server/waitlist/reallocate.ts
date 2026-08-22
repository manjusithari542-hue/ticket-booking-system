import type { Prisma } from "@prisma/client";
import { offerSeatToWaitlistHead, type FreedSeat } from "@/server/waitlist/cascade";

export type { FreedSeat };

/**
 * Handle seats freed by a cancellation: offer each to the head of its category's
 * waitlist, or release it to general availability. Iterating in seat order means
 * multiple freed seats of the same category are offered to successive people in
 * the queue (the first seat's offer flips its entry to OFFERED, so the next seat
 * claims the next WAITING entry).
 */
export async function reallocateOrRelease(
  tx: Prisma.TransactionClient,
  params: { showId: string; seats: FreedSeat[] },
): Promise<void> {
  for (const seat of params.seats) {
    await offerSeatToWaitlistHead(tx, { showId: params.showId, seat });
  }
}
