import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { createHold } from "@/server/holds/service";
import { createBooking } from "@/server/bookings/service";
import { assertLine, ensureProofUsers, getProofShow, hr, pickAvailableSeats, resetSeats, timestamp } from "./_harness";

/**
 * PROOF: user A's hold expires at the exact moment user B claims the seat and A
 * tries to check out. Across many iterations, EXACTLY ONE of them ends up with
 * the seat every time — never both (oversell), never neither (lost seat).
 *
 * The reaper is NOT running in this process, so the outcome is decided purely by
 * the TTL predicate + row locks inside the transactions.
 */
const ITER = 12;
const TTL = 1; // seconds

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(hr("ttl-race.ts — expiry vs checkout, at the exact boundary"));
  console.log(`  started ${timestamp()}  (reaper stopped; ${ITER} iterations)`);

  const show = await getProofShow();
  const [a, b] = await ensureProofUsers(2);
  const pool = await pickAvailableSeats(show.id, ITER);

  let aWins = 0;
  let bWins = 0;
  let violations = 0;

  for (let i = 0; i < ITER; i++) {
    const seat = pool[i]!;
    await resetSeats(show.id, [seat.seatId]);

    const hold = await createHold({ userId: a!, showId: show.id, seatIds: [seat.seatId], ttlSeconds: TTL });
    // Fire in a ±60ms window around the expiry instant so both outcomes occur:
    // sometimes A checks out a hair early (A wins), sometimes B reclaims (B wins).
    await sleep(TTL * 1000 + (Math.floor(Math.random() * 120) - 60));

    // A checks out; B claims — simultaneously.
    const [aRes, bRes] = await Promise.allSettled([
      createBooking({ userId: a!, holdToken: hold.holdToken }),
      createHold({ userId: b!, showId: show.id, seatIds: [seat.seatId], ttlSeconds: 60 }),
    ]);

    const aBooked = aRes.status === "fulfilled";
    const bHeld = bRes.status === "fulfilled";

    // Ground truth from the DB.
    const row = await prisma.showSeat.findFirstOrThrow({
      where: { showId: show.id, seatId: seat.seatId },
      select: { status: true, heldByUserId: true },
    });

    const exactlyOne = aBooked !== bHeld;
    const dbConsistent =
      (aBooked && row.status === "BOOKED") ||
      (bHeld && row.status === "HELD" && row.heldByUserId === b);
    if (!exactlyOne || !dbConsistent) {
      violations += 1;
      console.log(`  iter ${i}: VIOLATION aBooked=${aBooked} bHeld=${bHeld} db=${row.status}`);
    }
    if (aBooked) aWins += 1;
    if (bHeld) bWins += 1;
  }

  console.log(`\n  outcomes over ${ITER} iterations: A(checkout) won ${aWins}, B(reclaim) won ${bWins}`);
  console.log("  assertions:");
  const ok = [
    assertLine("A wins + B wins == iterations (exactly one each time)", aWins + bWins, ITER),
    assertLine("zero oversell/lost-seat violations", violations, 0),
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
