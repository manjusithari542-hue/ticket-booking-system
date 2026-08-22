import { randomBytes, randomUUID } from "node:crypto";

/**
 * ID and token generation. Database primary keys are cuid-like sortable IDs;
 * hold/offer tokens and booking references are unguessable random strings.
 */

// Crockford base32 (no I, L, O, U) — human-legible booking references.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** URL-safe, unguessable token. 24 bytes ≈ 192 bits of entropy. */
export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

/** A short, human-readable, unguessable booking reference, e.g. "BX-7F3K9Q2W". */
export function bookingRef(): string {
  const raw = randomBytes(6);
  let out = "";
  for (const b of raw) out += B32[b % 32];
  return `BX-${out}`;
}

/** A collision-resistant, roughly time-ordered ID for primary keys. */
export function newId(prefix?: string): string {
  const id = randomUUID().replace(/-/g, "");
  return prefix ? `${prefix}_${id}` : id;
}

export { randomUUID };
