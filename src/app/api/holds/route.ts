import { route, parseBody, created } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { Errors } from "@/lib/errors";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { createHoldSchema } from "@/lib/schemas";
import { createHold } from "@/server/holds/service";

export const runtime = "nodejs";

// POST /api/holds — place an all-or-nothing hold on a set of seats.
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const body = await parseBody(req, createHoldSchema);

  // Rate-limit hold creation per user per show so one script can't park a venue.
  const rl = rateLimit(`hold:${user.id}:${body.showId}`, env.HOLD_RATE_LIMIT_PER_MINUTE);
  if (!rl.ok) {
    throw Errors.rateLimited("Too many hold attempts; please slow down", {
      retryAfterMs: rl.retryAfterMs,
    });
  }

  const idempotencyKey = req.headers.get("Idempotency-Key");
  const result = await createHold({
    userId: user.id,
    showId: body.showId,
    seatIds: body.seatIds,
    idempotencyKey,
  });
  return created(result);
});
