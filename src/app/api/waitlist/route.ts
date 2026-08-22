import { created, ok, parseBody, route } from "@/lib/http";
import { requireUser } from "@/lib/authz";
import { formatMoney } from "@/lib/money";
import { joinWaitlistSchema } from "@/lib/schemas";
import { joinWaitlist, listUserWaitlist } from "@/server/waitlist/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/waitlist — join a sold-out category's FIFO queue.
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const body = await parseBody(req, joinWaitlistSchema);
  const result = await joinWaitlist({ userId: user.id, showId: body.showId, categoryId: body.categoryId });
  return created(result);
});

// GET /api/waitlist — the signed-in user's active waitlist entries.
export const GET = route(async () => {
  const user = await requireUser();
  const entries = await listUserWaitlist(user.id);
  return ok({
    entries: entries.map((e) => ({
      id: e.id,
      status: e.status,
      position: e.position,
      showId: e.showId,
      showTitle: e.show.title,
      venueName: e.show.venue.name,
      startsAt: e.show.startsAt.toISOString(),
      categoryName: e.category.name,
      offerToken: e.status === "OFFERED" ? e.offerToken : null,
      offerExpiresAt: e.offerExpiresAt ? e.offerExpiresAt.toISOString() : null,
    })),
  });
});
