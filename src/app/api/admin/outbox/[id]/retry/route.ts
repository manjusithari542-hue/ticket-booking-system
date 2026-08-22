import { ok, route } from "@/lib/http";
import { requireRole } from "@/lib/authz";
import { retryOutboxEvent } from "@/server/admin/outbox";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/admin/outbox/:id/retry — admin re-queues a failed/dead email event.
export const POST = route(async (_req: Request, ctx: Ctx) => {
  await requireRole("ADMIN");
  const { id } = await ctx.params;
  await retryOutboxEvent(id);
  return ok({ ok: true });
});
