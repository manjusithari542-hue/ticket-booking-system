import { ok, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { cancelBooking } from "@/server/bookings/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/bookings/:id/cancel — release seats (and, from Phase 4, cascade to the waitlist).
export const POST = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const result = await cancelBooking({ userId: user.id, bookingId: id });
  return ok(result);
});
