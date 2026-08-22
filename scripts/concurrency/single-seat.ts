import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { createHold } from "@/server/holds/service";
import {
  assertLine,
  ensureProofUsers,
  getProofShow,
  hr,
  pickAvailableSeats,
  resetSeats,
  timestamp,
} from "./_harness";

/**
 * PROOF: 100 parallel holds on ONE seat.
 * Expect exactly 1 success, 99 clean 409 SEATS_TAKEN, and exactly 1 HELD row.
 */
const N = 100;

async function main() {
  console.log(hr("single-seat.ts — 100 parallel holds on one seat"));
  console.log(`  started ${timestamp()}`);

  const show = await getProofShow();
  const [seat] = await pickAvailableSeats(show.id, 1);
  if (!seat) throw new Error("no available seat for proof");
  await resetSeats(show.id, [seat.seatId]);
  const users = await ensureProofUsers(N);
  console.log(`  show="${show.title}"  seat=${seat.label}  contenders=${N}`);

  const started = Date.now();
  const results = await Promise.allSettled(
    users.map((userId) =>
      createHold({ userId, showId: show.id, seatIds: [seat.seatId], ttlSeconds: 120 }),
    ),
  );
  const elapsed = Date.now() - started;

  let success = 0;
  let seatsTaken = 0;
  let other = 0;
  const otherCodes: string[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") {
      success += 1;
    } else if (r.reason instanceof AppError && r.reason.code === "SEATS_TAKEN") {
      seatsTaken += 1;
    } else {
      other += 1;
      otherCodes.push(r.reason instanceof AppError ? r.reason.code : String(r.reason));
    }
  }

  const heldRows = await prisma.showSeat.count({
    where: { showId: show.id, seatId: seat.seatId, status: "HELD" },
  });
  const bookedRows = await prisma.showSeat.count({
    where: { showId: show.id, seatId: seat.seatId, status: "BOOKED" },
  });

  console.log(`\n  completed in ${elapsed}ms`);
  console.log(`  outcomes: ${success} success, ${seatsTaken} SEATS_TAKEN(409), ${other} other`);
  if (otherCodes.length) console.log(`  other codes: ${otherCodes.join(", ")}`);

  console.log("\n  assertions:");
  const ok = [
    assertLine("exactly one hold succeeded", success, 1),
    assertLine("the other 99 were clean 409 SEATS_TAKEN", seatsTaken, N - 1),
    assertLine("no unexpected errors", other, 0),
    assertLine("exactly one HELD row for the seat", heldRows, 1),
    assertLine("no seat oversold to BOOKED", bookedRows, 0),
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
