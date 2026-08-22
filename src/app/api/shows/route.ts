import { created, parseBody, route } from "@/lib/http";
import { requireRole } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { createShowSchema } from "@/lib/schemas";
import { createShow } from "@/server/shows/create-show";

export const runtime = "nodejs";

// POST /api/shows — organiser/admin create a show with per-category pricing.
export const POST = route(async (req: Request) => {
  const user = await requireRole("ORGANISER", "ADMIN");
  const body = await parseBody(req, createShowSchema);

  // The layout must belong to the venue, and every priced category to the venue.
  const layout = await prisma.seatLayout.findUnique({ where: { id: body.layoutId } });
  if (!layout || layout.venueId !== body.venueId) throw Errors.validation("Layout does not belong to that venue");
  const cats = await prisma.seatCategory.findMany({ where: { venueId: body.venueId } });
  const validCat = new Set(cats.map((c) => c.id));
  for (const p of body.prices) {
    if (!validCat.has(p.categoryId)) throw Errors.validation("Priced a category that isn't in this venue");
  }

  const { showId, seatCount } = await createShow({
    title: body.title,
    kind: body.kind,
    description: body.description ?? null,
    posterHue: body.posterHue,
    venueId: body.venueId,
    layoutId: body.layoutId,
    organiserId: user.id,
    startsAt: new Date(body.startsAt),
    doorsAt: body.doorsAt ? new Date(body.doorsAt) : null,
    prices: body.prices,
  });

  return created({ showId, seatCount });
});
