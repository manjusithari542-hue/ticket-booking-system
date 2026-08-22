import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { createHold, type HoldResult } from "@/server/holds/service";
import {
  assertLine,
  countHeldBySeat,
  ensureProofUsers,
  getProofShow,
  hr,
  pickAvailableSeats,
  resetSeats,
  timestamp,
} from "./_harness";

/**
 * PROOF: 20 parallel requests for overlapping 4-seat blocks drawn from a pool of
 * 8 seats. Two customers grabbing D4→D7 and D7→D4 at the same instant would
 * deadlock without deterministic lock ordering.
 *
 * Expect: no oversell (no seat held by two holds), no partial claims (a winner
 * gets all 4 or none), and ZERO deadlock errors (Postgres SQLSTATE 40P01).
 */
const REQUESTS = 20;
const BLOCK = 4;
const POOL = 8;

async function main() {
  console.log(hr("multi-seat.ts — 20 parallel overlapping 4-seat blocks"));
  console.log(`  started ${timestamp()}`);

  const show = await getProofShow();
  const pool = await pickAvailableSeats(show.id, POOL);
  if (pool.length < POOL) throw new Error("not enough available seats for proof");
  await resetSeats(show.id, pool.map((s) => s.seatId));
  const users = await ensureProofUsers(REQUESTS);

  // 20 overlapping contiguous blocks of 4 within the 8-seat pool. Starts cycle
  // through {0,4,1,2,3}, so the disjoint left block [0..3] and right block [4..7]
  // are both attempted (they can BOTH win), alongside overlapping middles.
  const starts = [0, 4, 1, 2, 3];
  const blocks = Array.from({ length: REQUESTS }, (_, i) => {
    const start = starts[i % starts.length]!;
    return pool.slice(start, start + BLOCK);
  });
  console.log(
    `  show="${show.title}"  pool=[${pool.map((s) => s.label).join(",")}]  requests=${REQUESTS} × ${BLOCK} seats`,
  );
  console.log("  half the requests send seat IDs in REVERSED order (D7→D4) to");
  console.log("  mirror the classic deadlock setup; the service sorts before locking.");

  const started = Date.now();
  const results = await Promise.allSettled(
    blocks.map((block, i) => {
      const seatIds = block.map((s) => s.seatId);
      if (i % 2 === 0) seatIds.reverse(); // opposite request ordering
      return createHold({ userId: users[i]!, showId: show.id, seatIds, ttlSeconds: 120 });
    }),
  );
  const elapsed = Date.now() - started;

  const wins: HoldResult[] = [];
  let seatsTaken = 0;
  let deadlocks = 0;
  let lockTimeouts = 0;
  let other = 0;
  const otherCodes: string[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") {
      wins.push(r.value);
      continue;
    }
    const e = r.reason;
    if (e instanceof AppError && e.code === "SEATS_TAKEN") seatsTaken += 1;
    else if (e instanceof AppError && e.code === "LOCK_TIMEOUT") {
      const pg = (e.details as { pgCode?: string } | undefined)?.pgCode;
      if (pg === "40P01") deadlocks += 1;
      else lockTimeouts += 1;
    } else {
      other += 1;
      otherCodes.push(e instanceof AppError ? e.code : String(e));
    }
  }

  // Oversell check: no seat may appear in more than one winning hold.
  const seatWinCount = new Map<string, number>();
  for (const w of wins) for (const s of w.seats) seatWinCount.set(s.seatId, (seatWinCount.get(s.seatId) ?? 0) + 1);
  const oversoldSeats = [...seatWinCount.entries()].filter(([, c]) => c > 1);

  // Partial-claim check: every winning hold holds exactly BLOCK seats.
  const partials = wins.filter((w) => w.seats.length !== BLOCK);

  // DB-side truth: no pool seat has more than one HELD row.
  const heldMap = await countHeldBySeat(show.id, pool.map((s) => s.seatId));
  const dbDoubleHeld = [...heldMap.entries()].filter(([, c]) => c > 1);
  const totalHeld = [...heldMap.values()].reduce((a, b) => a + b, 0);

  console.log(`\n  completed in ${elapsed}ms`);
  console.log(`  outcomes: ${wins.length} success, ${seatsTaken} SEATS_TAKEN, ${deadlocks} deadlock, ${lockTimeouts} lock-timeout, ${other} other`);
  if (otherCodes.length) console.log(`  other codes: ${otherCodes.join(", ")}`);
  console.log(`  winners held ${totalHeld} seats total (${wins.length} × ${BLOCK} = ${wins.length * BLOCK})`);

  console.log("\n  assertions:");
  const ok = [
    assertLine("zero deadlock errors (40P01)", deadlocks, 0),
    assertLine("no seat won by two holds (no oversell)", oversoldSeats.length, 0),
    assertLine("no partial claims (winners hold all 4)", partials.length, 0),
    assertLine("DB shows no seat HELD by two rows", dbDoubleHeld.length, 0),
    assertLine("held-seat total equals winners × block size", totalHeld, wins.length * BLOCK),
    assertLine("at least one hold succeeded", wins.length >= 1, true),
    assertLine("no unexpected errors", other, 0),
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
