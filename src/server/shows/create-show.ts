import type { Prisma, ShowKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { materializeShowSeats } from "@/server/shows/materialize";

export type CreateShowInput = {
  title: string;
  kind: ShowKind;
  description?: string | null;
  posterHue?: number;
  venueId: string;
  layoutId: string;
  organiserId: string;
  startsAt: Date;
  doorsAt?: Date | null;
  prices: { categoryId: string; priceMinor: number; currency?: "INR" | "USD" }[];
};

/** Create a show + its per-category prices + all ShowSeat rows in one transaction. */
export async function createShowTx(
  tx: Prisma.TransactionClient,
  input: CreateShowInput,
): Promise<{ showId: string; seatCount: number }> {
  const show = await tx.show.create({
    data: {
      title: input.title,
      kind: input.kind,
      description: input.description ?? null,
      posterHue: input.posterHue ?? 200,
      venueId: input.venueId,
      layoutId: input.layoutId,
      organiserId: input.organiserId,
      startsAt: input.startsAt,
      doorsAt: input.doorsAt ?? null,
      status: "PUBLISHED",
      prices: {
        create: input.prices.map((p) => ({
          categoryId: p.categoryId,
          priceMinor: p.priceMinor,
          currency: p.currency ?? "INR",
        })),
      },
    },
  });

  const seatCount = await materializeShowSeats(tx, show.id);
  return { showId: show.id, seatCount };
}

export async function createShow(input: CreateShowInput) {
  return prisma.$transaction((tx) => createShowTx(tx, input));
}
