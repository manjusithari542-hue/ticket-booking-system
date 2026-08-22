import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { formatInZone } from "@/lib/time";
import { Eyebrow } from "@/components/ui";
import { getOffer } from "@/server/offers/service";
import { AcceptOfferButton } from "@/features/offers/accept-offer-button";

export const dynamic = "force-dynamic";

export default async function OfferPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/offers/${token}`);

  let offer;
  try {
    offer = await getOffer(token, user.id);
  } catch (err) {
    if (err instanceof AppError && (err.httpStatus === 404 || err.httpStatus === 403)) notFound();
    throw err;
  }

  const resolved = offer.status !== "OFFERED";
  const expired = offer.expired;

  return (
    <main className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--paper-2)] p-8">
        <Eyebrow>A seat opened up</Eyebrow>
        <h1 className="mt-2 font-display text-3xl text-[var(--ink)]">{offer.show.title}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {offer.show.venue.name} · {formatInZone(new Date(offer.show.startsAt), offer.show.venue.timezone, { dateStyle: "full", timeStyle: "short" })}
        </p>

        <div className="my-6 flex items-center justify-between rounded-lg border border-[var(--line)] bg-white px-4 py-3">
          <div>
            <div className="font-mono text-xl">{offer.seatLabel}</div>
            <div className="text-xs text-[var(--muted)]">{offer.categoryName}</div>
          </div>
          <div className="font-mono text-xl font-semibold">{offer.priceLabel}</div>
        </div>

        {resolved || expired ? (
          <div className="rounded-md border border-[var(--line)] bg-[var(--paper)] p-4 text-center">
            <p className="text-[var(--ink)]">
              {resolved ? "This offer has already been resolved." : "This offer has expired and moved to the next person in line."}
            </p>
            <Link href="/account/waitlist" className="mt-2 inline-block text-sm text-[var(--marquee)] underline">
              Back to your waitlist
            </Link>
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm text-[var(--muted)]">
              This seat is held for you until{" "}
              <span className="font-medium text-[var(--ink)]">
                {offer.expiresAt ? formatInZone(new Date(offer.expiresAt), offer.show.venue.timezone, { timeStyle: "short" }) : "soon"}
              </span>
              . Claim it before then, or it passes to the next person.
            </p>
            <AcceptOfferButton token={token} />
          </>
        )}
      </div>
    </main>
  );
}
