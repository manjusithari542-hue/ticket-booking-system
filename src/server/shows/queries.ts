import { Prisma, prisma } from "@/lib/db";

export type ShowListItem = {
  id: string;
  title: string;
  kind: "MOVIE" | "CONCERT";
  posterHue: number;
  startsAt: string;
  venueName: string;
  city: string;
  timezone: string;
  minPriceMinor: number;
  currency: string;
  available: number;
  total: number;
  soldOut: boolean;
};

/** Published shows with an effective-availability summary, for the browse grid. */
export async function listPublishedShows(filter: { q?: string; kind?: "MOVIE" | "CONCERT" }): Promise<ShowListItem[]> {
  const shows = await prisma.show.findMany({
    where: {
      status: "PUBLISHED",
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.q ? { title: { contains: filter.q, mode: "insensitive" } } : {}),
    },
    include: { venue: true, prices: true },
    orderBy: { startsAt: "asc" },
  });
  if (shows.length === 0) return [];

  const counts = await prisma.$queryRaw<{ showId: string; avail: number; total: number }[]>(Prisma.sql`
    SELECT "showId",
      count(*) FILTER (WHERE status = 'AVAILABLE' OR (status = 'HELD' AND "heldUntil" <= now()))::int AS avail,
      count(*)::int AS total
    FROM "ShowSeat"
    WHERE "showId" IN (${Prisma.join(shows.map((s) => s.id))})
    GROUP BY "showId"
  `);
  const byShow = new Map(counts.map((c) => [c.showId, c]));

  return shows.map((s) => {
    const c = byShow.get(s.id) ?? { avail: 0, total: 0 };
    const minPriceMinor = s.prices.length ? Math.min(...s.prices.map((p) => p.priceMinor)) : 0;
    return {
      id: s.id,
      title: s.title,
      kind: s.kind,
      posterHue: s.posterHue,
      startsAt: s.startsAt.toISOString(),
      venueName: s.venue.name,
      city: s.venue.city,
      timezone: s.venue.timezone,
      minPriceMinor,
      currency: s.prices[0]?.currency ?? "INR",
      available: c.avail,
      total: c.total,
      soldOut: c.avail === 0,
    };
  });
}
