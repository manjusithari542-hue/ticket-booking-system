import { route, ok } from "@/lib/http";
import { getCurrentUser } from "@/lib/authz";
import { getSeatMap } from "@/server/seatmap/get-seatmap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic"; // never cache seat availability

type Ctx = { params: Promise<{ id: string }> };

// GET /api/shows/:id/seats — the seat map read model (effective status per seat).
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  const map = await getSeatMap(id, user?.id ?? null);
  return ok(map);
});
