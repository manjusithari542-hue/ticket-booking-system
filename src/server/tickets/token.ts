import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { Errors } from "@/lib/errors";

/**
 * A QR code is a bearer token, so we never encode a raw database ID. The QR
 * carries `bookingRef.HMAC(bookingRef, QR_SECRET)`; anyone can read the ref, but
 * without the secret they cannot forge the signature, so they cannot print a
 * valid ticket. Verification is a constant-time comparison.
 */
function sign(ref: string): string {
  return createHmac("sha256", env.QR_SECRET).update(ref).digest("base64url");
}

export function signBookingRef(ref: string): string {
  return `${ref}.${sign(ref)}`;
}

/** Returns the booking reference if the signature is valid, else throws. */
export function verifyTicketToken(token: string): string {
  const idx = token.lastIndexOf(".");
  if (idx <= 0) throw Errors.ticketInvalid();
  const ref = token.slice(0, idx);
  const provided = Buffer.from(token.slice(idx + 1));
  const expected = Buffer.from(sign(ref));
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw Errors.ticketInvalid();
  }
  return ref;
}
