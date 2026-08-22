import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { addSeconds } from "@/lib/time";
import { createShowTx } from "@/server/shows/create-show";
import { createHold } from "@/server/holds/service";
import { createBooking, cancelBooking } from "@/server/bookings/service";
import { joinWaitlist } from "@/server/waitlist/service";
import { acceptOffer } from "@/server/offers/service";
import { expireOffersOnce } from "@/server/waitlist/expire-offers";
import { assertLine, hr, timestamp } from "./concurrency/_harness";

/**
 * PROOF: 5 waitlisted users, one cancellation, each offer left to expire.
 * Assert the offer walks the queue strictly in FIFO order and the single freed
 * seat is never double-sold. Expiries are fast-forwarded (offerExpiresAt set to
 * the past) so the real expiry cascade runs without waiting on wall-clock TTL.
 */
async function setup() {
  const pw = await hashPassword("x");
  const tag = Date.now();
  const org = await prisma.user.create({ data: { email: `wlorg-${tag}@t`, name: "Org", role: "ORGANISER", passwordHash: pw } });
  const booker = await prisma.user.create({ data: { email: `wlbk-${tag}@t`, name: "Booker", role: "CUSTOMER", passwordHash: pw } });
  const waiters = await Promise.all(
    [1, 2, 3, 4, 5].map((i) =>
      prisma.user.create({ data: { email: `wl-${tag}-${i}@t`, name: `Waiter ${i}`, role: "CUSTOMER", passwordHash: pw } }),
    ),
  );
  const venue = await prisma.venue.create({ data: { name: `WL Venue ${tag}`, city: "T", timezone: "Asia/Kolkata" } });
  const prem = await prisma.seatCategory.create({ data: { venueId: venue.id, name: "Premium", rank: 0 } });
  const layout = await prisma.seatLayout.create({ data: { venueId: venue.id, name: "L" } });
  await prisma.seat.create({ data: { layoutId: layout.id, categoryId: prem.id, section: "Main", rowLabel: "A", seatNumber: 1, gridX: 0, gridY: 0 } });
  const { showId } = await prisma.$transaction((tx) =>
    createShowTx(tx, {
      title: `WL Show ${tag}`,
      kind: "CONCERT",
      venueId: venue.id,
      layoutId: layout.id,
      organiserId: org.id,
      startsAt: addSeconds(new Date(), 7 * 86_400),
      prices: [{ categoryId: prem.id, priceMinor: 100_000 }],
    }),
  );
  return { showId, categoryId: prem.id, booker, waiters };
}

async function currentOffered(showId: string, categoryId: string) {
  const e = await prisma.waitlistEntry.findFirst({
    where: { showId, categoryId, status: "OFFERED" },
    select: { id: true, userId: true, offerToken: true },
  });
  return e;
}

async function countOffered(showId: string, categoryId: string) {
  return prisma.waitlistEntry.count({ where: { showId, categoryId, status: "OFFERED" } });
}
async function countBooked(showId: string) {
  return prisma.showSeat.count({ where: { showId, status: "BOOKED" } });
}

async function main() {
  console.log(hr("waitlist-cascade.ts — offer walks the queue, seat never double-sold"));
  console.log(`  started ${timestamp()}`);

  const { showId, categoryId, booker, waiters } = await setup();

  // Booker takes the only Premium seat → category sold out.
  const seat = await prisma.showSeat.findFirstOrThrow({ where: { showId, categoryId } });
  const hold = await createHold({ userId: booker.id, showId, seatIds: [seat.seatId] });
  const booking = await createBooking({ userId: booker.id, holdToken: hold.holdToken });

  // Five users join the waitlist, in order.
  const positions: number[] = [];
  for (const w of waiters) {
    const r = await joinWaitlist({ userId: w.id, showId, categoryId });
    positions.push(r.position);
  }
  console.log(`  seat sold; queue positions = [${positions.join(",")}]`);

  let maxConcurrentOffers = 0;
  let maxBooked = await countBooked(showId); // 1 (booker)

  // Cancel → the seat is offered to the head (waiter 1).
  await cancelBooking({ userId: booker.id, bookingId: booking.bookingId });
  maxConcurrentOffers = Math.max(maxConcurrentOffers, await countOffered(showId, categoryId));

  const offeredSequence: string[] = [];
  let cur = await currentOffered(showId, categoryId);
  if (cur) offeredSequence.push(cur.userId);

  // Let each of the first four offers expire; the cascade walks to the next.
  for (let step = 0; step < 4 && cur; step++) {
    await prisma.waitlistEntry.update({ where: { id: cur.id }, data: { offerExpiresAt: new Date(Date.now() - 1000) } });
    await expireOffersOnce();
    maxConcurrentOffers = Math.max(maxConcurrentOffers, await countOffered(showId, categoryId));
    maxBooked = Math.max(maxBooked, await countBooked(showId));
    cur = await currentOffered(showId, categoryId);
    if (cur) offeredSequence.push(cur.userId);
  }

  // The 5th in line accepts.
  let accepted = false;
  if (cur?.offerToken) {
    await acceptOffer({ userId: cur.userId, token: cur.offerToken });
    accepted = true;
  }
  maxBooked = Math.max(maxBooked, await countBooked(showId));

  // Final state.
  const entries = await prisma.waitlistEntry.findMany({
    where: { showId, categoryId },
    select: { userId: true, status: true },
  });
  const statusByUser = new Map(entries.map((e) => [e.userId, e.status]));
  const confirmed = await prisma.booking.count({ where: { showId, status: "CONFIRMED" } });

  const expectedOrder = waiters.map((w) => w.id);
  const w = (i: number) => waiters[i]!.id;

  console.log(`\n  offered order matched waiters: ${offeredSequence.map((u) => `W${waiters.findIndex((x) => x.id === u) + 1}`).join(" → ")}`);
  console.log(`  final: W1..W4 expired, W5 converted; confirmed bookings for show = ${confirmed}`);

  console.log("\n  assertions:");
  const ok = [
    assertLine("queue positions were 1..5", positions, [1, 2, 3, 4, 5]),
    assertLine("offer walked the queue in FIFO order", offeredSequence, expectedOrder),
    assertLine("never more than one live offer for the seat", maxConcurrentOffers, 1),
    assertLine("seat never double-sold (max BOOKED at once)", maxBooked, 1),
    assertLine("W1..W4 expired", [w(0), w(1), w(2), w(3)].map((u) => statusByUser.get(u)), ["EXPIRED", "EXPIRED", "EXPIRED", "EXPIRED"]),
    assertLine("W5 converted", statusByUser.get(w(4)), "CONVERTED"),
    assertLine("the 5th accepted", accepted, true),
    assertLine("exactly one confirmed booking remains (booker cancelled)", confirmed, 1),
  ].every(Boolean);

  console.log(`\n  RESULT: ${ok ? "PASS ✅" : "FAIL ❌"}`);
  await prisma.$disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
