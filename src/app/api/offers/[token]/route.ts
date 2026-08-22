import { ok, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { getOffer } from "@/server/offers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

// GET /api/offers/:token — read-only offer details for the acceptance screen.
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { token } = await ctx.params;
  const result = await getOffer(token, user.id);
  return ok(result);
});
