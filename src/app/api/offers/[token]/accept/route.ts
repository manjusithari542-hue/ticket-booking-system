import { created, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { acceptOffer } from "@/server/offers/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ token: string }> };

// POST /api/offers/:token/accept — convert a live offer into a booking.
export const POST = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { token } = await ctx.params;
  const result = await acceptOffer({ userId: user.id, token });
  return created(result);
});
