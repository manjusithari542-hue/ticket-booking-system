import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { addSeconds } from "@/lib/time";
import { createShowTx } from "@/server/shows/create-show";

let counter = 0;
const uniq = () => `${Date.now()}_${++counter}`;

export async function makeUser(role: Role = "CUSTOMER") {
  const tag = uniq();
  return prisma.user.create({
    data: {
      email: `t_${tag}@test.local`,
      name: `Test ${tag}`,
      role,
      passwordHash: await hashPassword("password123"),
    },
  });
}

export type Fixture = {
  showId: string;
  venueId: string;
  categoryId: string;
  organiserId: string;
  seats: { showSeatId: string; seatId: string; label: string }[];
};

export async function makeShowWithSeats(
  opts: { seatCount?: number; organiserId?: string; startsInSeconds?: number; priceMinor?: number } = {},
): Promise<Fixture> {
  const seatCount = opts.seatCount ?? 6;
  const organiserId = opts.organiserId ?? (await makeUser("ORGANISER")).id;
  const tag = uniq();

  const venue = await prisma.venue.create({
    data: { name: `Venue ${tag}`, city: "Testville", timezone: "Asia/Kolkata" },
  });
  const category = await prisma.seatCategory.create({
    data: { venueId: venue.id, name: "Standard", rank: 0 },
  });
  const layout = await prisma.seatLayout.create({ data: { venueId: venue.id, name: "Layout" } });
  await prisma.seat.createMany({
    data: Array.from({ length: seatCount }, (_, i) => ({
      layoutId: layout.id,
      categoryId: category.id,
      section: "Main",
      rowLabel: "A",
      seatNumber: i + 1,
      gridX: i,
      gridY: 0,
    })),
  });

  const { showId } = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: `Show ${tag}`,
      kind: "MOVIE",
      venueId: venue.id,
      layoutId: layout.id,
      organiserId,
      startsAt: addSeconds(new Date(), opts.startsInSeconds ?? 86_400),
      prices: [{ categoryId: category.id, priceMinor: opts.priceMinor ?? 20_000 }],
    }),
  );

  const seats = await prisma.showSeat.findMany({
    where: { showId },
    include: { seat: true },
    orderBy: { seat: { seatNumber: "asc" } },
  });

  return {
    showId,
    venueId: venue.id,
    categoryId: category.id,
    organiserId,
    seats: seats.map((s) => ({
      showSeatId: s.id,
      seatId: s.seatId,
      label: `${s.seat.rowLabel}${s.seat.seatNumber}`,
    })),
  };
}
