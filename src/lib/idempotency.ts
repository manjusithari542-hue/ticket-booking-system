import { createHash } from "node:crypto";

/**
 * Stable hash of a request's meaningful inputs. Stored alongside a replayed
 * Idempotency-Key so that reusing a key with a *different* payload is rejected
 * rather than silently returning the wrong result.
 */
export function requestHash(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
