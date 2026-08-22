import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { __setEmailProviderForTests } from "@/server/email/provider";
import { createHold } from "@/server/holds/service";
import { createBooking } from "@/server/bookings/service";
import { runOutboxOnce } from "@/server/outbox/worker";
import { makeShowWithSeats, makeUser } from "./factory";

async function book() {
  const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
  const user = await makeUser();
  const hold = await createHold({ userId: user.id, showId, seatIds: [seats[0]!.seatId] });
  return createBooking({ userId: user.id, holdToken: hold.holdToken });
}

afterAll(() => __setEmailProviderForTests(null));

describe("transactional outbox", () => {
  it("drains a booking.confirmed event to SENT with a provider message id", async () => {
    __setEmailProviderForTests(null); // default console provider
    const b = await book();
    // Drain until our event is sent (robust to any backlog of pending events).
    let event = null;
    for (let i = 0; i < 10; i++) {
      await runOutboxOnce(50);
      event = await prisma.outboxEvent.findUnique({
        where: { dedupeKey: `booking.confirmed:${b.bookingId}` },
      });
      if (event?.status === "SENT") break;
    }
    expect(event?.status).toBe("SENT");
    expect(event?.providerMessageId).toBeTruthy();
  });

  it("retries a failing handler with backoff, then dead-letters after maxAttempts", async () => {
    const event = await prisma.outboxEvent.create({
      data: { type: "test.always_fails", payload: {}, maxAttempts: 5 },
    });
    let status = "PENDING";
    for (let i = 0; i < 6 && status !== "DEAD"; i++) {
      await runOutboxOnce(50);
      const row = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
      status = row.status;
      if (status !== "DEAD") {
        // Fast-forward the backoff so the next drain re-picks it immediately.
        await prisma.outboxEvent.update({
          where: { id: event.id },
          data: { nextAttemptAt: new Date(Date.now() - 1000) },
        });
      }
    }
    const final = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(final.status).toBe("DEAD");
    expect(final.attempts).toBe(5);
    expect(final.lastError).toContain("unknown outbox event type");
  });

  it("a booking still succeeds (CONFIRMED) even when the email provider is unreachable", async () => {
    __setEmailProviderForTests({
      name: "boom",
      async send() {
        throw new Error("SMTP unreachable");
      },
    });
    const b = await book();
    // Booking itself is already committed; the email just fails and will retry.
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: b.bookingId } });
    expect(booking.status).toBe("CONFIRMED");

    await runOutboxOnce(50);
    const event = await prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `booking.confirmed:${b.bookingId}` },
    });
    expect(event.status).toBe("FAILED");
    expect(event.lastError).toContain("SMTP unreachable");
    __setEmailProviderForTests(null);
  });
});
