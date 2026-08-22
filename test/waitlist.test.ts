import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { createHold } from "@/server/holds/service";
import { createBooking, cancelBooking } from "@/server/bookings/service";
import { joinWaitlist, withdrawWaitlist } from "@/server/waitlist/service";
import { acceptOffer } from "@/server/offers/service";
import { expireOffersOnce } from "@/server/waitlist/expire-offers";
import { makeShowWithSeats, makeUser } from "./factory";

/** Book a single seat (its own booking) so we can free exactly one later. */
async function bookOne(userId: string, showId: string, seatId: string) {
  const hold = await createHold({ userId, showId, seatIds: [seatId] });
  return createBooking({ userId, holdToken: hold.holdToken });
}

/** Set up a two-seat show, both seats booked → the category is sold out. */
async function soldOut() {
  const fx = await makeShowWithSeats({ seatCount: 2, priceMinor: 100_000 });
  const booker = await makeUser();
  const b0 = await bookOne(booker.id, fx.showId, fx.seats[0]!.seatId);
  const b1 = await bookOne(booker.id, fx.showId, fx.seats[1]!.seatId);
  return { ...fx, booker, bookings: [b0, b1] };
}

async function offeredEntry(showId: string, categoryId: string) {
  return prisma.waitlistEntry.findFirst({ where: { showId, categoryId, status: "OFFERED" } });
}

describe("waitlist & offer cascade", () => {
  it("refuses to join when the category still has seats (NOT_SOLD_OUT)", async () => {
    const { showId, categoryId } = await makeShowWithSeats({ seatCount: 2 });
    const u = await makeUser();
    await expect(joinWaitlist({ userId: u.id, showId, categoryId })).rejects.toMatchObject({
      code: "NOT_SOLD_OUT",
    });
  });

  it("joins a sold-out category FIFO and rejects a second entry (ALREADY_WAITLISTED)", async () => {
    const { showId, categoryId } = await soldOut();
    const u = await makeUser();
    const r = await joinWaitlist({ userId: u.id, showId, categoryId });
    expect(r.status).toBe("WAITING");
    await expect(joinWaitlist({ userId: u.id, showId, categoryId })).rejects.toMatchObject({
      code: "ALREADY_WAITLISTED",
    });
  });

  it("on cancellation, reserves the freed seat against the queue head", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    const w2 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await joinWaitlist({ userId: w2.id, showId, categoryId });

    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });

    const offered = await offeredEntry(showId, categoryId);
    expect(offered?.userId).toBe(w1.id); // head of the queue
    const seat = await prisma.showSeat.findFirstOrThrow({ where: { reservedForEntryId: offered!.id } });
    expect(seat.status).toBe("HELD");
    expect(seat.heldByUserId).toBe(w1.id); // the seat is actually held for them
  });

  it("accepting an offer converts it into a WAITLIST_OFFER booking", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });

    const offered = await offeredEntry(showId, categoryId);
    const res = await acceptOffer({ userId: w1.id, token: offered!.offerToken! });
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
    expect(booking.source).toBe("WAITLIST_OFFER");
    const seat = await prisma.showSeat.findFirstOrThrow({ where: { id: offered!.offeredShowSeatId! } });
    expect(seat.status).toBe("BOOKED");
    const entry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: offered!.id } });
    expect(entry.status).toBe("CONVERTED");
  });

  it("an expired offer cascades to the next person in line", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    const w2 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await joinWaitlist({ userId: w2.id, showId, categoryId });
    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });

    const first = await offeredEntry(showId, categoryId);
    expect(first?.userId).toBe(w1.id);
    // Fast-forward the offer past expiry, then sweep.
    await prisma.waitlistEntry.update({ where: { id: first!.id }, data: { offerExpiresAt: new Date(Date.now() - 1000) } });
    await expireOffersOnce();

    const second = await offeredEntry(showId, categoryId);
    expect(second?.userId).toBe(w2.id);
    const expired = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: first!.id } });
    expect(expired.status).toBe("EXPIRED");
  });

  it("accepting an already-expired offer fails with OFFER_EXPIRED (token checked in-tx)", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });
    const offered = await offeredEntry(showId, categoryId);
    await prisma.waitlistEntry.update({ where: { id: offered!.id }, data: { offerExpiresAt: new Date(Date.now() - 1000) } });
    await expect(acceptOffer({ userId: w1.id, token: offered!.offerToken! })).rejects.toMatchObject({
      code: "OFFER_EXPIRED",
    });
  });

  it("withdrawing a live offer releases the seat and cascades immediately", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    const w2 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await joinWaitlist({ userId: w2.id, showId, categoryId });
    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });
    const first = await offeredEntry(showId, categoryId);

    await withdrawWaitlist({ userId: w1.id, entryId: first!.id });

    const second = await offeredEntry(showId, categoryId);
    expect(second?.userId).toBe(w2.id);
  });

  it("when the queue empties mid-cascade, the seat returns to general availability", async () => {
    const { showId, categoryId, bookings, booker } = await soldOut();
    const w1 = await makeUser();
    await joinWaitlist({ userId: w1.id, showId, categoryId });
    await cancelBooking({ userId: booker.id, bookingId: bookings[0]!.bookingId });
    const offered = await offeredEntry(showId, categoryId);
    const seatId = offered!.offeredShowSeatId!;

    await withdrawWaitlist({ userId: w1.id, entryId: offered!.id }); // queue now empty

    const seat = await prisma.showSeat.findUniqueOrThrow({ where: { id: seatId } });
    expect(seat.status).toBe("AVAILABLE");
    expect(seat.reservedForEntryId).toBeNull();
  });
});
