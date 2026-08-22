/**
 * Small in-process fixed-window rate limiter. Used to cap hold creation per user
 * per show, so one script cannot park an entire venue.
 *
 * Tradeoff: state is per-process, so on a multi-node deploy each node has its own
 * window. That is acceptable here (single long-lived process) and documented in
 * the write-up; production would move this to Redis behind the same signature.
 */
type Bucket = { count: number; resetAt: number };

const g = globalThis as unknown as { __rateBuckets?: Map<string, Bucket> };
const buckets = g.__rateBuckets ?? new Map<string, Bucket>();
if (process.env.NODE_ENV !== "production") g.__rateBuckets = buckets;

export function rateLimit(
  key: string,
  limit: number,
  windowMs = 60_000,
): { ok: boolean; remaining: number; retryAfterMs: number } {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterMs: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, remaining: 0, retryAfterMs: bucket.resetAt - now };
  }
  bucket.count += 1;
  return { ok: true, remaining: limit - bucket.count, retryAfterMs: 0 };
}
