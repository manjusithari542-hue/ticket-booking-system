import { route, ok } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { releaseHold } from "@/server/holds/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ token: string }> };

// DELETE /api/holds/:token — explicit release (checkout abandoned). Idempotent.
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { token } = await ctx.params;
  const result = await releaseHold({ userId: user.id, token });
  return ok({ released: result.released });
});
