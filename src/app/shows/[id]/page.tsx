import { notFound } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { formatInZone } from "@/lib/time";
import { Badge, Eyebrow } from "@/components/ui";
import { getSeatMap } from "@/server/seatmap/get-seatmap";
import { ShowRoom } from "@/features/seatmap/show-room";
import { WaitlistJoin } from "@/features/seatmap/waitlist-join";

export const dynamic = "force-dynamic";

export default async function ShowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();

  let map;
  try {
    map = await getSeatMap(id, user?.id ?? null);
  } catch (err) {
    if (err instanceof AppError && err.httpStatus === 404) notFound();
    throw err;
  }
  const { show } = map;

  const soldOutCategories = map.categories.filter((c) => c.availableCount === 0);

  // The user's existing waitlist entries for this show (to reflect "on the list").
  const initialEntries = user
    ? await prisma.waitlistEntry.findMany({
        where: { showId: id, userId: user.id, status: { in: ["WAITING", "OFFERED"] } },
        select: { categoryId: true, status: true, position: true },
      })
    : [];
  const initial: Record<string, { status: "WAITING" | "OFFERED"; position: number }> = {};
  for (const e of initialEntries) initial[e.categoryId] = { status: e.status as "WAITING" | "OFFERED", position: e.position };

  const when = formatInZone(new Date(show.startsAt), show.venue.timezone, { dateStyle: "full", timeStyle: "short" });

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href="/" className="text-sm text-[var(--muted)] hover:text-[var(--ink)]">
        ← All shows
      </Link>

      <header className="mt-4 flex flex-col justify-between gap-4 border-b border-[var(--line)] pb-6 sm:flex-row sm:items-end">
        <div>
          <Eyebrow>{show.kind === "MOVIE" ? "Now showing" : "Live"}</Eyebrow>
          <h1 className="mt-2 font-display text-3xl leading-tight text-[var(--ink)] sm:text-4xl">{show.title}</h1>
          <p className="mt-2 text-[15px] text-[var(--muted)]">
            {show.venue.name} · {show.venue.city} &nbsp;·&nbsp; {when}
          </p>
          {show.description ? <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">{show.description}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          {map.soldOut ? <Badge tone="red">Sold out</Badge> : <Badge tone="dim">{map.counts.AVAILABLE} seats open</Badge>}
        </div>
      </header>

      <div className="mt-6">
        <ShowRoom data={map} viewer={user ? { id: user.id, name: user.name ?? "You" } : null} />
      </div>

      {soldOutCategories.length > 0 && (
        <div className="mt-6">
          <WaitlistJoin showId={show.id} categories={soldOutCategories} isAuthed={!!user} initial={initial} />
        </div>
      )}
    </main>
  );
}
