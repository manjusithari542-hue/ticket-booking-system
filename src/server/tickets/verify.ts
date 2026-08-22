import { Prisma, criticalTx } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { verifyTicketToken } from "@/server/tickets/token";

export type TicketVerifyResult = {
  valid: boolean;
  status: "VALID" | "CANCELLED";
  bookingRef: string;
  showTitle: string;
  venueName: string;
  startsAt: string;
  holderName: string;
  seats: string[];
  scannedAt: string; // when this booking was first scanned (now, on first use)
};

/**
 * Validate a ticket token and mark it scanned on FIRST use. A second scan is
 * rejected with the first scan's timestamp. The signature check happens first
 * (tampered payloads never reach the database); the scan flip happens inside a
 * transaction that locks the booking row, so two simultaneous scans can't both
 * "win" the first-scan.
 */
export async function verifyAndScanTicket(token: string): Promise<TicketVerifyResult> {
  const bookingRef = verifyTicketToken(token); // throws TICKET_INVALID on bad signature

  const booking = await criticalTx(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; status: string; scannedAt: Date | null }[]
    >(Prisma.sql`
      SELECT id, status::text AS status, "scannedAt"
      FROM "Booking" WHERE "bookingRef" = ${bookingRef}
      FOR UPDATE
    `);
    const row = rows[0];
    if (!row) throw Errors.ticketInvalid();

    if (row.status === "CANCELLED") {
      return { id: row.id, cancelled: true, scannedAt: row.scannedAt };
    }
    if (row.scannedAt) {
      throw Errors.ticketAlreadyUsed({ scannedAt: row.scannedAt.toISOString() });
    }
    const scannedAt = new Date();
    await tx.booking.update({ where: { id: row.id }, data: { scannedAt } });
    return { id: row.id, cancelled: false, scannedAt };
  });

  const full = await prisma.booking.findUniqueOrThrow({
    where: { id: booking.id },
    include: {
      user: { select: { name: true } },
      show: { include: { venue: true } },
      seats: { select: { seatLabel: true } },
    },
  });

  return {
    valid: !booking.cancelled,
    status: booking.cancelled ? "CANCELLED" : "VALID",
    bookingRef: full.bookingRef,
    showTitle: full.show.title,
    venueName: full.show.venue.name,
    startsAt: full.show.startsAt.toISOString(),
    holderName: full.user.name,
    seats: full.seats.map((s) => s.seatLabel),
    scannedAt: (booking.scannedAt ?? new Date()).toISOString(),
  };
}
