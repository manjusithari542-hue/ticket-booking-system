import { ok, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { withdrawWaitlist } from "@/server/waitlist/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// DELETE /api/waitlist/:id — withdraw; if holding a live offer, cascade immediately.
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const result = await withdrawWaitlist({ userId: user.id, entryId: id });
  return ok(result);
});
