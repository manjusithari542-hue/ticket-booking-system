import { route, ok } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { extendHold } from "@/server/holds/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ token: string }> };

// POST /api/holds/:token/extend — extend a hold once, only by the holder.
export const POST = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { token } = await ctx.params;
  const result = await extendHold({ userId: user.id, token });
  return ok(result);
});
