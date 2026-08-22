import { describe, it, expect } from "vitest";
import { createHold } from "@/server/holds/service";
import { createBooking } from "@/server/bookings/service";
import { signBookingRef } from "@/server/tickets/token";
import { verifyAndScanTicket } from "@/server/tickets/verify";
import { makeShowWithSeats, makeUser } from "./factory";

async function bookAndToken() {
  const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
  const user = await makeUser();
  const hold = await createHold({ userId: user.id, showId, seatIds: [seats[0]!.seatId] });
  const booking = await createBooking({ userId: user.id, holdToken: hold.holdToken });
  return { booking, token: signBookingRef(booking.bookingRef) };
}

describe("QR ticket verification (a QR is a bearer token)", () => {
  it("verifies a valid ticket and marks it scanned on first use", async () => {
    const { token } = await bookAndToken();
    const res = await verifyAndScanTicket(token);
    expect(res.valid).toBe(true);
    expect(res.status).toBe("VALID");
    expect(res.seats.length).toBeGreaterThan(0);
  });

  it("rejects a second scan with ALREADY_USED and the first scan's timestamp", async () => {
    const { token } = await bookAndToken();
    const first = await verifyAndScanTicket(token);
    await expect(verifyAndScanTicket(token)).rejects.toMatchObject({
      code: "TICKET_ALREADY_USED",
      details: { scannedAt: first.scannedAt },
    });
  });

  it("rejects a tampered payload — signature verification fails", async () => {
    const { booking } = await bookAndToken();
    const goodToken = signBookingRef(booking.bookingRef);
    // Flip the last character of the signature.
    const tampered = goodToken.slice(0, -1) + (goodToken.endsWith("A") ? "B" : "A");
    await expect(verifyAndScanTicket(tampered)).rejects.toMatchObject({ code: "TICKET_INVALID" });
  });

  it("rejects a forged ref with a bogus signature", async () => {
    await expect(verifyAndScanTicket("BX-FORGED.not-a-real-signature")).rejects.toMatchObject({
      code: "TICKET_INVALID",
    });
  });
});
