import { Prisma, prisma } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { env } from "@/lib/env";
import { currentVersion } from "@/server/realtime/seat-events";

export type SeatMapSeat = {
  showSeatId: string;
  seatId: string;
  label: string;
  section: string;
  rowLabel: string;
  seatNumber: number;
  gridX: number;
  gridY: number;
  categoryId: string;
  priceMinor: number;
  currency: string;
  status: "AVAILABLE" | "HELD" | "BOOKED";
  mine: boolean;
  heldByOffer: boolean;
  heldUntil: string | null;
  accessible: boolean;
};

type RawSeat = Omit<SeatMapSeat, "label" | "heldUntil"> & { heldUntil: Date | null };

/**
 * The seat map read model. Effective status is computed in SQL:
 *   status = BOOKED, or HELD only while heldUntil > now(), else AVAILABLE.
 * This is the TTL predicate — a stale HELD row reads AVAILABLE the microsecond
 * its timestamp passes, with no scheduler involved.
 */
export async function getSeatMap(showId: string, viewerUserId?: string | null) {
  const show = await prisma.show.findUnique({
    where: { id: showId },
    include: {
      venue: true,
      layout: true,
      organiser: { select: { id: true, name: true } },
      prices: { include: { category: true } },
    },
  });
  if (!show) throw Errors.notFound("Show not found");

  const viewer = viewerUserId ?? "";
  const rawSeats = await prisma.$queryRaw<RawSeat[]>(Prisma.sql`
    SELECT
      ss.id AS "showSeatId",
      ss."seatId",
      ss."categoryId",
      ss."priceMinor",
      ss.currency::text AS currency,
      s.section,
      s."rowLabel",
      s."seatNumber",
      s."gridX",
      s."gridY",
      s."isAccessible" AS accessible,
      (CASE
        WHEN ss.status = 'BOOKED' THEN 'BOOKED'
        WHEN ss.status = 'HELD' AND ss."heldUntil" > now() THEN 'HELD'
        ELSE 'AVAILABLE'
      END) AS status,
      ((ss.status = 'HELD' AND ss."heldUntil" > now() AND ss."heldByUserId" = ${viewer})
        OR (ss.status = 'BOOKED' AND EXISTS (
          SELECT 1 FROM "BookingSeat" bs JOIN "Booking" b ON b.id = bs."bookingId"
          WHERE bs."showSeatId" = ss.id AND b."userId" = ${viewer} AND b.status = 'CONFIRMED'
        ))) AS mine,
      (ss.status = 'HELD' AND ss."heldUntil" > now() AND ss."reservedForEntryId" IS NOT NULL) AS "heldByOffer",
      (CASE WHEN ss.status = 'HELD' AND ss."heldUntil" > now() THEN ss."heldUntil" ELSE NULL END) AS "heldUntil"
    FROM "ShowSeat" ss
    JOIN "Seat" s ON s.id = ss."seatId"
    WHERE ss."showId" = ${showId}
    ORDER BY s."gridY" ASC, s."gridX" ASC
  `);

  const seats: SeatMapSeat[] = rawSeats.map((s) => ({
    ...s,
    label: `${s.rowLabel}${s.seatNumber}`,
    heldUntil: s.heldUntil ? s.heldUntil.toISOString() : null,
  }));

  type Counts = { total: number; AVAILABLE: number; HELD: number; BOOKED: number };
  const counts = seats.reduce<Counts>(
    (acc, s) => {
      acc.total += 1;
      acc[s.status] += 1;
      return acc;
    },
    { total: 0, AVAILABLE: 0, HELD: 0, BOOKED: 0 },
  );

  // Per-category availability drives the "sold out → waitlist" affordance.
  const categoryAvailability = new Map<string, number>();
  for (const s of seats) {
    if (s.status === "AVAILABLE") {
      categoryAvailability.set(s.categoryId, (categoryAvailability.get(s.categoryId) ?? 0) + 1);
    }
  }

  const categories = show.prices
    .map((p) => ({
      id: p.categoryId,
      name: p.category.name,
      rank: p.category.rank,
      priceMinor: p.priceMinor,
      currency: p.currency,
      availableCount: categoryAvailability.get(p.categoryId) ?? 0,
    }))
    .sort((a, b) => a.rank - b.rank);

  const version = await currentVersion(showId);

  return {
    show: {
      id: show.id,
      title: show.title,
      kind: show.kind,
      description: show.description,
      posterHue: show.posterHue,
      startsAt: show.startsAt.toISOString(),
      doorsAt: show.doorsAt ? show.doorsAt.toISOString() : null,
      status: show.status,
      organiser: show.organiser,
      venue: {
        id: show.venue.id,
        name: show.venue.name,
        city: show.venue.city,
        timezone: show.venue.timezone,
      },
      layout: { id: show.layout.id, name: show.layout.name },
    },
    categories,
    seats,
    counts,
    soldOut: counts.AVAILABLE === 0,
    version,
    ttlSeconds: env.HOLD_TTL_SECONDS,
  };
}

export type SeatMap = Awaited<ReturnType<typeof getSeatMap>>;
