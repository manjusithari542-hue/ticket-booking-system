import { ok, route } from "@/lib/http";
import { requireRole } from "@/lib/authz";
import { verifyAndScanTicket } from "@/server/tickets/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

// GET /api/tickets/verify/:token — door check-in. Staff only (organiser/admin);
// the signed token is validated first, then the booking is marked scanned once.
export const GET = route(async (_req: Request, ctx: Ctx) => {
  await requireRole("ORGANISER", "ADMIN");
  const { token } = await ctx.params;
  const result = await verifyAndScanTicket(token);
  return ok(result);
});
