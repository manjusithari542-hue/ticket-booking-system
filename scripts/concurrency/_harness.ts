import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";

/** Shared helpers for the concurrency proofs. All proofs run against the real
 * Postgres so they exercise the actual FOR UPDATE / constraint machinery. */

const PROOF_SHOW_TITLE = "The Grand Budapest Hotel"; // seeded fully-available show

export async function getProofShow() {
  return prisma.show.findFirstOrThrow({ where: { title: PROOF_SHOW_TITLE } });
}

let cachedHash: string | null = null;
export async function ensureProofUsers(n: number): Promise<string[]> {
  cachedHash ??= await hashPassword("proof-user");
  const emails = Array.from({ length: n }, (_, i) => `proof${i + 1}@proof.test`);
  await prisma.user.createMany({
    data: emails.map((email, i) => ({
      email,
      name: `Proof User ${i + 1}`,
      role: "CUSTOMER" as const,
      passwordHash: cachedHash!,
    })),
    skipDuplicates: true,
  });
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, email: true },
  });
  // Preserve deterministic ordering by email index.
  return emails.map((e) => users.find((u) => u.email === e)!.id);
}

export type PickedSeat = { seatId: string; showSeatId: string; label: string };

export async function pickAvailableSeats(showId: string, count: number): Promise<PickedSeat[]> {
  const rows = await prisma.showSeat.findMany({
    where: { showId, status: "AVAILABLE" },
    include: { seat: true },
    orderBy: [{ seat: { gridY: "asc" } }, { seat: { gridX: "asc" } }],
    take: count,
  });
  return rows.map((r) => ({
    seatId: r.seatId,
    showSeatId: r.id,
    label: `${r.seat.rowLabel}${r.seat.seatNumber}`,
  }));
}

/** Force a set of seats back to AVAILABLE so a proof is repeatable. */
export async function resetSeats(showId: string, seatIds: string[]): Promise<void> {
  await prisma.showSeat.updateMany({
    where: { showId, seatId: { in: seatIds } },
    data: {
      status: "AVAILABLE",
      heldByUserId: null,
      heldUntil: null,
      holdToken: null,
      holdExtendedAt: null,
      reservedForEntryId: null,
    },
  });
}

export async function countHeldBySeat(showId: string, seatIds: string[]) {
  const rows = await prisma.showSeat.groupBy({
    by: ["seatId"],
    where: { showId, seatId: { in: seatIds }, status: "HELD" },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.seatId, r._count._all]));
}

export function hr(title: string) {
  const line = "─".repeat(72);
  return `\n${line}\n  ${title}\n${line}`;
}

export function assertLine(label: string, actual: unknown, expected: unknown): boolean {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  const mark = pass ? "PASS" : "FAIL";
  // eslint-disable-next-line no-console
  console.log(`  [${mark}] ${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  return pass;
}

export function timestamp() {
  return new Date().toISOString();
}
