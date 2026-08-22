import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { sumMinor } from "@/lib/money";
import { createHold } from "@/server/holds/service";
import { createBooking, cancelBooking } from "@/server/bookings/service";
import { makeShowWithSeats, makeUser } from "./factory";

async function book(userId: string, showId: string, seatIds: string[]) {
  const hold = await createHold({ userId, showId, seatIds });
  return createBooking({ userId, holdToken: hold.holdToken });
}

describe("bookings & cancellation", () => {
  it("converts a hold into a CONFIRMED booking and marks seats BOOKED", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 4, priceMinor: 30_000 });
    const user = await makeUser();
    const b = await book(user.id, showId, [seats[0]!.seatId, seats[1]!.seatId]);
    expect(b.status).toBe("CONFIRMED");
    expect(b.totalMinor).toBe(60_000); // integer minor units, exact
    expect(await prisma.showSeat.count({ where: { showId, status: "BOOKED" } })).toBe(2);
  });

  it("revenue reconciles exactly against booking rows (integer minor units)", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 4, priceMinor: 45_000 });
    const u1 = await makeUser();
    const u2 = await makeUser();
    await book(u1.id, showId, [seats[0]!.seatId]);
    await book(u2.id, showId, [seats[1]!.seatId, seats[2]!.seatId]);
    const rows = await prisma.booking.findMany({ where: { showId, status: "CONFIRMED" } });
    const revenue = sumMinor(rows.map((r) => r.totalMinor));
    expect(revenue).toBe(45_000 * 3);
  });

  it("writes the confirmation email to the outbox in the same transaction", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const user = await makeUser();
    const b = await book(user.id, showId, [seats[0]!.seatId]);
    const event = await prisma.outboxEvent.findUnique({
      where: { dedupeKey: `booking.confirmed:${b.bookingId}` },
    });
    expect(event?.status).toBe("PENDING");
  });

  it("a customer cannot cancel another customer's booking (403)", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const owner = await makeUser();
    const other = await makeUser();
    const b = await book(owner.id, showId, [seats[0]!.seatId]);
    await expect(cancelBooking({ userId: other.id, bookingId: b.bookingId })).rejects.toMatchObject({
      code: "FORBIDDEN",
      httpStatus: 403,
    });
  });

  it("cancelling releases the seats back to AVAILABLE", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const owner = await makeUser();
    const b = await book(owner.id, showId, [seats[0]!.seatId]);
    await cancelBooking({ userId: owner.id, bookingId: b.bookingId });
    const row = await prisma.showSeat.findFirst({ where: { showId, seatId: seats[0]!.seatId } });
    expect(row?.status).toBe("AVAILABLE");
    const booking = await prisma.booking.findUnique({ where: { id: b.bookingId } });
    expect(booking?.status).toBe("CANCELLED");
  });

  it("refuses to book an expired hold with HOLD_EXPIRED (410)", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const user = await makeUser();
    const hold = await createHold({ userId: user.id, showId, seatIds: [seats[0]!.seatId], ttlSeconds: 1 });
    await new Promise((r) => setTimeout(r, 1100));
    await expect(createBooking({ userId: user.id, holdToken: hold.holdToken })).rejects.toMatchObject({
      code: "HOLD_EXPIRED",
      httpStatus: 410,
    });
  });

  it("Idempotency-Key replays the same booking", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const user = await makeUser();
    const hold = await createHold({ userId: user.id, showId, seatIds: [seats[0]!.seatId] });
    const key = `bk-${Date.now()}`;
    const r1 = await createBooking({ userId: user.id, holdToken: hold.holdToken, idempotencyKey: key });
    const r2 = await createBooking({ userId: user.id, holdToken: hold.holdToken, idempotencyKey: key });
    expect(r2.bookingId).toBe(r1.bookingId);
    expect(r2.replayed).toBe(true);
  });
});
