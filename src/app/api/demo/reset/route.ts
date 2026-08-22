import { ok, route } from "@/lib/http";
import { requireRole } from "@/lib/authz";
import { seedDatabase } from "@/server/demo/seed";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/demo/reset — re-seed the demo database. Admin-only so the hosted
// demo can be restored to a known state (incl. the sold-out show + waitlist).
export const POST = route(async () => {
  await requireRole("ADMIN");
  await seedDatabase();
  return ok({ ok: true, reseeded: true });
});
