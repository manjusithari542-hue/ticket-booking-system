import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { formatInZone } from "@/lib/time";
import { Badge, ButtonLink, EmptyState, Eyebrow } from "@/components/ui";
import { listUserWaitlist } from "@/server/waitlist/service";

export const dynamic = "force-dynamic";
import { WithdrawButton } from "@/features/waitlist/withdraw-button";

export default async function WaitlistPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/waitlist");
  const entries = await listUserWaitlist(user.id);

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Eyebrow>Your account</Eyebrow>
      <div className="mt-2 flex items-end justify-between">
        <h1 className="font-display text-3xl text-[var(--ink)]">Waitlist</h1>
        <Link href="/account/tickets" className="text-sm text-[var(--marquee)] hover:underline">
          My tickets →
        </Link>
      </div>

      <div className="mt-6 space-y-3">
        {entries.length === 0 ? (
          <EmptyState title="You’re not on any waitlists">
            Join a sold-out show’s waitlist and we’ll offer you a seat the moment one frees up.
          </EmptyState>
        ) : (
          entries.map((e) => {
            const offered = e.status === "OFFERED" && e.offerToken;
            return (
              <div key={e.id} className="rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-lg text-[var(--ink)]">{e.show.title}</h3>
                      {offered ? <Badge tone="gold">Seat offered</Badge> : <Badge tone="dim">In queue · #{e.position}</Badge>}
                    </div>
                    <div className="mt-0.5 text-sm text-[var(--muted)]">
                      {e.category.name} · {e.show.venue.name} · {formatInZone(e.show.startsAt, e.show.venue.timezone)}
                    </div>
                  </div>
                  <WithdrawButton entryId={e.id} />
                </div>
                {offered ? (
                  <div className="mt-3 flex items-center justify-between rounded-md border border-[color-mix(in_srgb,var(--gild)_40%,transparent)] bg-[color-mix(in_srgb,var(--gild)_8%,transparent)] px-3 py-2">
                    <span className="text-sm text-[var(--ink)]">
                      A seat is held for you
                      {e.offerExpiresAt ? ` until ${formatInZone(e.offerExpiresAt, e.show.venue.timezone, { timeStyle: "short" })}` : ""}.
                    </span>
                    <ButtonLink href={`/offers/${e.offerToken}`} className="h-9">
                      Claim it
                    </ButtonLink>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </main>
  );
}
