import Link from "next/link";
import { Badge, Eyebrow, EmptyState } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { listPublishedShows, type ShowListItem } from "@/server/shows/queries";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string }>;
}) {
  const sp = await searchParams;
  const kind = sp.kind === "MOVIE" || sp.kind === "CONCERT" ? sp.kind : undefined;
  const shows = await listPublishedShows({ q: sp.q, kind });

  const tabs = [
    { label: "All", value: undefined },
    { label: "Movies", value: "MOVIE" },
    { label: "Concerts", value: "CONCERT" },
  ] as const;

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="py-12 sm:py-16">
        <Eyebrow>Now playing</Eyebrow>
        <h1 className="mt-3 max-w-2xl font-display text-4xl leading-[1.05] text-[var(--ink)] sm:text-5xl">
          Pick your seats from a live map.
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[var(--muted)]">
          Real-time availability, a countdown-backed hold while you check out, and an automatic
          waitlist when a show sells out. Every booking emails a signed QR ticket.
        </p>
      </section>

      <div className="flex flex-col gap-4 border-y border-[var(--line)] py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1">
          {tabs.map((t) => {
            const active = kind === t.value || (!kind && !t.value);
            const params = new URLSearchParams();
            if (t.value) params.set("kind", t.value);
            if (sp.q) params.set("q", sp.q);
            return (
              <Link
                key={t.label}
                href={`/?${params.toString()}`}
                className={
                  "rounded-full px-3.5 py-1.5 text-sm transition-colors " +
                  (active
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "text-[var(--muted)] hover:bg-[var(--paper-2)]")
                }
              >
                {t.label}
              </Link>
            );
          })}
        </div>
        <form method="get" className="flex gap-2">
          {kind ? <input type="hidden" name="kind" value={kind} /> : null}
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Search events…"
            className="h-9 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm sm:w-64"
          />
        </form>
      </div>

      <section className="grid grid-cols-1 gap-5 py-10 sm:grid-cols-2 lg:grid-cols-3">
        {shows.length === 0 ? (
          <div className="sm:col-span-2 lg:col-span-3">
            <EmptyState title="No shows match">Try a different filter or search term.</EmptyState>
          </div>
        ) : (
          shows.map((s) => <ShowCard key={s.id} show={s} />)
        )}
      </section>
    </main>
  );
}

function ShowCard({ show }: { show: ShowListItem }) {
  const when = formatInZone(new Date(show.startsAt), show.timezone, { dateStyle: "medium", timeStyle: "short" });
  const bg = `hsl(${show.posterHue} 42% 18%)`;
  const glow = `hsl(${show.posterHue} 55% 42%)`;
  return (
    <Link
      href={`/shows/${show.id}`}
      className="group block overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] transition-transform duration-150 hover:-translate-y-0.5"
    >
      <div className="relative aspect-[5/6] overflow-hidden p-5" style={{ backgroundColor: bg }}>
        <div className="flex items-center gap-1.5" aria-hidden>
          {Array.from({ length: 7 }).map((_, i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: glow, opacity: 0.9 }} />
          ))}
        </div>
        <div className="absolute inset-x-5 bottom-5">
          <span className="text-[11px] uppercase tracking-[0.18em] text-white/60">{show.kind}</span>
          <h3 className="mt-1 font-display text-2xl leading-tight text-[#f4eee1]">{show.title}</h3>
          <div className="mt-1 text-sm text-white/70">
            {show.venueName} · {show.city}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between px-4 py-3.5">
        <div className="text-sm text-[var(--ink)]">
          <div>{when}</div>
          <div className="font-mono text-xs text-[var(--muted)]">from {formatMoney(show.minPriceMinor, show.currency as "INR")}</div>
        </div>
        {show.soldOut ? (
          <Badge tone="red">Sold out · waitlist</Badge>
        ) : show.available <= 12 ? (
          <Badge tone="gold">{show.available} left</Badge>
        ) : (
          <Badge tone="dim">Available</Badge>
        )}
      </div>
    </Link>
  );
}
