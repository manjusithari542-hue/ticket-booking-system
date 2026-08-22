import "@/lib/bootstrap-env";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { bookingRef, randomToken } from "@/lib/ids";
import { addSeconds } from "@/lib/time";
import { createShowTx } from "@/server/shows/create-show";

/* eslint-disable no-console */

// ── Layout builder ───────────────────────────────────────────────────────────
// A row is a list of seat "segments" separated by a one-column aisle gap, so
// layouts can be non-rectangular with real aisles and uneven row lengths.
type CatKey = "PREM" | "STD";
type RowSpec = { label: string; cat: CatKey; segments: number[]; accessible?: number[] };

function buildSeatRows(
  layoutId: string,
  section: string,
  rows: RowSpec[],
  catId: Record<CatKey, string>,
): Prisma.SeatCreateManyInput[] {
  const seats: Prisma.SeatCreateManyInput[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    let num = 0;
    for (let s = 0; s < row.segments.length; s++) {
      for (let i = 0; i < row.segments[s]!; i++) {
        num += 1;
        seats.push({
          layoutId,
          categoryId: catId[row.cat],
          section,
          rowLabel: row.label,
          seatNumber: num,
          gridX: x,
          gridY: y,
          isAccessible: row.accessible?.includes(num) ?? false,
        });
        x += 1;
      }
      x += 1; // aisle gap before the next segment
    }
  });
  return seats;
}

const DAY = 86_400;

async function main() {
  console.log("Seeding…");

  // ── Idempotent reset (child → parent) ──────────────────────────────────────
  await prisma.$transaction([
    prisma.seatEvent.deleteMany(),
    prisma.bookingSeat.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.waitlistEntry.deleteMany(),
    prisma.showSeat.deleteMany(),
    prisma.showCategoryPrice.deleteMany(),
    prisma.show.deleteMany(),
    prisma.seat.deleteMany(),
    prisma.seatCategory.deleteMany(),
    prisma.seatLayout.deleteMany(),
    prisma.venue.deleteMany(),
    prisma.outboxEvent.deleteMany(),
    prisma.idempotencyKey.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  // ── Users (all roles). Shared password for demo simplicity. ────────────────
  const pw = await hashPassword("password123");
  const mk = (email: string, name: string, role: "CUSTOMER" | "ORGANISER" | "ADMIN") =>
    prisma.user.create({ data: { email, name, role, passwordHash: pw } });

  const admin = await mk("admin@boxoffice.test", "Ava Admin", "ADMIN");
  const organiser1 = await mk("organiser@boxoffice.test", "Omar Organiser", "ORGANISER");
  const organiser2 = await mk("organiser2@boxoffice.test", "Olga Organiser", "ORGANISER");
  const customers = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      mk(`customer${i + 1}@boxoffice.test`, `Customer ${i + 1}`, "CUSTOMER"),
    ),
  );
  console.log(`  users: 1 admin, 2 organisers, ${customers.length} customers`);

  // ── Venue 1: Prithvi Grand Cinema (movies) — uneven rows + aisles ──────────
  const v1 = await prisma.venue.create({
    data: { name: "Prithvi Grand Cinema", city: "Mumbai", timezone: "Asia/Kolkata" },
  });
  const v1Prem = await prisma.seatCategory.create({ data: { venueId: v1.id, name: "Premium", rank: 0 } });
  const v1Std = await prisma.seatCategory.create({ data: { venueId: v1.id, name: "Standard", rank: 1 } });
  const l1 = await prisma.seatLayout.create({ data: { venueId: v1.id, name: "Main Auditorium" } });
  await prisma.seat.createMany({
    data: buildSeatRows(l1.id, "Stalls", [
      { label: "A", cat: "STD", segments: [8] },
      { label: "B", cat: "STD", segments: [10] },
      { label: "C", cat: "STD", segments: [5, 5] },
      { label: "D", cat: "PREM", segments: [6, 6] },
      { label: "E", cat: "PREM", segments: [6, 6] },
      { label: "F", cat: "PREM", segments: [6, 6] },
      { label: "G", cat: "PREM", segments: [6, 6] },
      { label: "H", cat: "STD", segments: [4, 6, 4] },
      { label: "J", cat: "STD", segments: [4, 6, 4] },
      { label: "K", cat: "STD", segments: [7, 7], accessible: [1, 14] },
    ], { PREM: v1Prem.id, STD: v1Std.id }),
  });

  // ── Venue 2: Riverside Amphitheatre (concerts) — sectioned, curved feel ────
  const v2 = await prisma.venue.create({
    data: { name: "Riverside Amphitheatre", city: "Bengaluru", timezone: "Asia/Kolkata" },
  });
  const v2Prem = await prisma.seatCategory.create({ data: { venueId: v2.id, name: "Premium", rank: 0 } });
  const v2Std = await prisma.seatCategory.create({ data: { venueId: v2.id, name: "Standard", rank: 1 } });
  const l2 = await prisma.seatLayout.create({ data: { venueId: v2.id, name: "Lawn & Terraces" } });
  await prisma.seat.createMany({
    data: buildSeatRows(l2.id, "Terrace", [
      { label: "A", cat: "PREM", segments: [5, 8, 5] },
      { label: "B", cat: "PREM", segments: [5, 8, 5] },
      { label: "C", cat: "PREM", segments: [6, 8, 6] },
      { label: "D", cat: "STD", segments: [6, 10, 6] },
      { label: "E", cat: "STD", segments: [7, 10, 7] },
      { label: "F", cat: "STD", segments: [7, 10, 7], accessible: [1, 24] },
    ], { PREM: v2Prem.id, STD: v2Std.id }),
  });

  // ── Venue 3: Studio 8 Black Box (small; used for the sold-out show) ────────
  const v3 = await prisma.venue.create({
    data: { name: "Studio 8 Black Box", city: "Mumbai", timezone: "Asia/Kolkata" },
  });
  const v3Prem = await prisma.seatCategory.create({ data: { venueId: v3.id, name: "Premium", rank: 0 } });
  const v3Std = await prisma.seatCategory.create({ data: { venueId: v3.id, name: "Standard", rank: 1 } });
  const l3 = await prisma.seatLayout.create({ data: { venueId: v3.id, name: "Studio Floor" } });
  await prisma.seat.createMany({
    data: buildSeatRows(l3.id, "Floor", [
      { label: "A", cat: "PREM", segments: [6] },
      { label: "B", cat: "PREM", segments: [6] },
      { label: "C", cat: "STD", segments: [8] },
      { label: "D", cat: "STD", segments: [8] },
    ], { PREM: v3Prem.id, STD: v3Std.id }),
  });
  console.log("  venues: 3 (movies, concert, small studio)");

  const now = new Date();

  // ── Shows ──────────────────────────────────────────────────────────────────
  const show1 = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: "Interstellar — 70mm Re-release",
      kind: "MOVIE",
      description: "Nolan's space epic, back on the big screen in 70mm.",
      posterHue: 212,
      venueId: v1.id,
      layoutId: l1.id,
      organiserId: organiser1.id,
      startsAt: addSeconds(now, 2 * DAY),
      doorsAt: addSeconds(now, 2 * DAY - 1800),
      prices: [
        { categoryId: v1Prem.id, priceMinor: 45_000 },
        { categoryId: v1Std.id, priceMinor: 25_000 },
      ],
    }),
  );

  const show2 = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: "Midnight Symphony under the Stars",
      kind: "CONCERT",
      description: "An open-air night of orchestral film scores.",
      posterHue: 286,
      venueId: v2.id,
      layoutId: l2.id,
      organiserId: organiser2.id,
      startsAt: addSeconds(now, 5 * DAY),
      doorsAt: addSeconds(now, 5 * DAY - 3600),
      prices: [
        { categoryId: v2Prem.id, priceMinor: 300_000 },
        { categoryId: v2Std.id, priceMinor: 150_000 },
      ],
    }),
  );

  const show3 = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: "The Grand Budapest Hotel",
      kind: "MOVIE",
      description: "Wes Anderson's caper, a one-night revival.",
      posterHue: 24,
      venueId: v1.id,
      layoutId: l1.id,
      organiserId: organiser1.id,
      startsAt: addSeconds(now, 1 * DAY),
      doorsAt: addSeconds(now, 1 * DAY - 1800),
      prices: [
        { categoryId: v1Prem.id, priceMinor: 40_000 },
        { categoryId: v1Std.id, priceMinor: 22_000 },
      ],
    }),
  );

  // Sold-out show — every seat booked, plus a waiting queue, so the waitlist
  // cascade is demonstrable with zero setup.
  const show4 = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: "Arijit Singh — Live (Sold Out)",
      kind: "CONCERT",
      description: "An intimate sold-out evening. Join the waitlist for returns.",
      posterHue: 344,
      venueId: v3.id,
      layoutId: l3.id,
      organiserId: organiser2.id,
      startsAt: addSeconds(now, 3 * DAY),
      doorsAt: addSeconds(now, 3 * DAY - 1800),
      prices: [
        { categoryId: v3Prem.id, priceMinor: 500_000 },
        { categoryId: v3Std.id, priceMinor: 250_000 },
      ],
    }),
  );
  console.log("  shows: 4 (incl. 1 deliberately sold out)");

  // ── Realistic in-progress state on show1: a few live holds + some bookings ─
  const s1Seats = await prisma.showSeat.findMany({
    where: { showId: show1.showId },
    include: { seat: true },
    orderBy: [{ seat: { gridY: "asc" } }, { seat: { gridX: "asc" } }],
  });
  // Live holds by another customer (so the map shows "held by someone else").
  const heldToken = randomToken();
  const heldSeatIds = s1Seats.filter((s) => s.seat.rowLabel === "E").slice(0, 3).map((s) => s.id);
  await prisma.showSeat.updateMany({
    where: { id: { in: heldSeatIds } },
    data: {
      status: "HELD",
      heldByUserId: customers[4]!.id,
      heldUntil: addSeconds(now, 540), // ~9 minutes remaining
      holdToken: heldToken,
    },
  });
  // A confirmed booking by customer 1 (two Standard seats in row A).
  const bookSeats = async (
    userId: string,
    showId: string,
    seatRows: (typeof s1Seats)[number][],
    source: "DIRECT" | "WAITLIST_OFFER" = "DIRECT",
  ) => {
    const total = seatRows.reduce((sum, s) => sum + s.priceMinor, 0);
    await prisma.$transaction(async (tx) => {
      await tx.booking.create({
        data: {
          bookingRef: bookingRef(),
          userId,
          showId,
          status: "CONFIRMED",
          source,
          totalMinor: total,
          currency: seatRows[0]!.currency,
          seats: {
            create: seatRows.map((s) => ({
              showSeatId: s.id,
              priceMinor: s.priceMinor,
              seatLabel: `${s.seat.rowLabel}${s.seat.seatNumber}`,
            })),
          },
        },
      });
      await tx.showSeat.updateMany({
        where: { id: { in: seatRows.map((s) => s.id) } },
        data: { status: "BOOKED", heldByUserId: null, heldUntil: null, holdToken: null },
      });
    });
  };
  await bookSeats(customers[0]!.id, show1.showId, s1Seats.filter((s) => s.seat.rowLabel === "A").slice(0, 2));

  // ── Sell out show4 across four customers, then queue three on the waitlist ──
  const s4Seats = await prisma.showSeat.findMany({
    where: { showId: show4.showId },
    include: { seat: true },
    orderBy: [{ seat: { gridY: "asc" } }, { seat: { gridX: "asc" } }],
  });
  const chunk = Math.ceil(s4Seats.length / 4);
  for (let i = 0; i < 4; i++) {
    const slice = s4Seats.slice(i * chunk, (i + 1) * chunk);
    if (slice.length) await bookSeats(customers[i]!.id, show4.showId, slice);
  }
  // Waitlist: customers 5,6,7 wait on the Premium category (FIFO).
  for (let i = 0; i < 3; i++) {
    await prisma.waitlistEntry.create({
      data: {
        showId: show4.showId,
        categoryId: v3Prem.id,
        userId: customers[4 + i]!.id,
        position: i + 1,
        status: "WAITING",
      },
    });
  }
  console.log("  show4 sold out; 3 customers queued on the Premium waitlist");

  console.log("\nDemo logins (password: password123)");
  console.log("  admin@boxoffice.test        (ADMIN)");
  console.log("  organiser@boxoffice.test    (ORGANISER)");
  console.log("  customer1@boxoffice.test    (CUSTOMER)");
  console.log("\nSeed complete.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
