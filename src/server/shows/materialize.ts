import type { Prisma } from "@prisma/client";

/**
 * Materialise one ShowSeat row per seat in the show's layout. Status, price and
 * hold state are per-show, so this is a row per seat per show — the right call.
 * The rejected alternative (computing availability from a bookings table) cannot
 * be locked per seat, which is exactly what the no-oversell guarantee needs.
 *
 * Runs inside the same transaction as Show creation, so a half-materialised show
 * can never exist.
 */
export async function materializeShowSeats(
  tx: Prisma.TransactionClient,
  showId: string,
): Promise<number> {
  const show = await tx.show.findUniqueOrThrow({
    where: { id: showId },
    include: {
      prices: true,
      layout: { include: { seats: true } },
    },
  });

  const priceByCategory = new Map(show.prices.map((p) => [p.categoryId, p]));

  const rows: Prisma.ShowSeatCreateManyInput[] = show.layout.seats.map((seat) => {
    const price = priceByCategory.get(seat.categoryId);
    if (!price) {
      throw new Error(
        `Show ${showId}: seat ${seat.id} is category ${seat.categoryId} but no price was set for that category`,
      );
    }
    return {
      showId,
      seatId: seat.id,
      categoryId: seat.categoryId,
      priceMinor: price.priceMinor,
      currency: price.currency,
      status: "AVAILABLE",
    };
  });

  const result = await tx.showSeat.createMany({ data: rows });
  return result.count;
}
