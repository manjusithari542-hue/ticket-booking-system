import { Prisma, prisma } from "@/lib/db";

export type OrganiserShow = {
  id: string;
  title: string;
  kind: "MOVIE" | "CONCERT";
  startsAt: string;
  venueName: string;
  status: string;
  capacity: number;
  sold: number;
  bookings: number;
  revenueMinor: number; // integer minor units — reconciles exactly against booking rows
  currency: string;
};

/** Booking summary + revenue per event (integer minor units). Pass an organiser
 * id to scope to their shows; omit to include all (admin view). */
export async function listOrganiserShows(organiserId?: string): Promise<OrganiserShow[]> {
  const shows = await prisma.show.findMany({
    where: organiserId ? { organiserId } : {},
    include: { venue: true, prices: true },
    orderBy: { startsAt: "desc" },
  });
  if (shows.length === 0) return [];
  const ids = shows.map((s) => s.id);

  const seats = await prisma.$queryRaw<{ showId: string; total: number; sold: number }[]>(Prisma.sql`
    SELECT "showId", count(*)::int AS total, count(*) FILTER (WHERE status = 'BOOKED')::int AS sold
    FROM "ShowSeat" WHERE "showId" IN (${Prisma.join(ids)}) GROUP BY "showId"
  `);
  const seatBy = new Map(seats.map((s) => [s.showId, s]));

  const rev = await prisma.booking.groupBy({
    by: ["showId"],
    where: { showId: { in: ids }, status: "CONFIRMED" },
    _sum: { totalMinor: true },
    _count: { _all: true },
  });
  const revBy = new Map(rev.map((r) => [r.showId, r]));

  return shows.map((s) => {
    const st = seatBy.get(s.id) ?? { total: 0, sold: 0 };
    const rv = revBy.get(s.id);
    return {
      id: s.id,
      title: s.title,
      kind: s.kind,
      startsAt: s.startsAt.toISOString(),
      venueName: s.venue.name,
      status: s.status,
      capacity: st.total,
      sold: st.sold,
      bookings: rv?._count._all ?? 0,
      revenueMinor: rv?._sum.totalMinor ?? 0,
      currency: s.prices[0]?.currency ?? "INR",
    };
  });
}

/** Venues (with layouts + categories) an organiser can create shows against. */
export async function listVenuesForShowCreation() {
  return prisma.venue.findMany({
    include: {
      layouts: true,
      categories: { orderBy: { rank: "asc" } },
    },
    orderBy: { name: "asc" },
  });
}
