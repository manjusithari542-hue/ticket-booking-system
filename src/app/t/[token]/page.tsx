import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { formatInZone } from "@/lib/time";
import { Eyebrow } from "@/components/ui";
import { verifyAndScanTicket, type TicketVerifyResult } from "@/server/tickets/verify";

export const dynamic = "force-dynamic";

/**
 * Staff check-in screen. The ticket QR points here. Only organiser/admin may
 * scan; the GET marks the ticket scanned on first use (a second load is
 * rejected as already-used).
 */
export default async function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/t/${token}`);

  if (user.role === "CUSTOMER") {
    return (
      <Frame tone="neutral" title="Staff check-in only">
        This link is for door staff to scan tickets. Your own tickets live under{" "}
        <Link href="/account/tickets" className="text-[var(--marquee)] underline">
          My tickets
        </Link>
        .
      </Frame>
    );
  }

  let result: TicketVerifyResult | null = null;
  let error: AppError | null = null;
  try {
    result = await verifyAndScanTicket(token);
  } catch (err) {
    if (err instanceof AppError) error = err;
    else throw err;
  }

  if (error?.code === "TICKET_ALREADY_USED") {
    const scannedAt = (error.details as { scannedAt?: string } | undefined)?.scannedAt;
    return (
      <Frame tone="warn" title="Already scanned">
        This ticket was already checked in{scannedAt ? ` at ${new Date(scannedAt).toLocaleString()}` : ""}.
      </Frame>
    );
  }
  if (error || !result) {
    return (
      <Frame tone="bad" title="Invalid ticket">
        This QR could not be verified. It may be forged or from a different event.
      </Frame>
    );
  }
  if (result.status === "CANCELLED") {
    return (
      <Frame tone="bad" title="Cancelled booking">
        {result.bookingRef} was cancelled — do not admit.
      </Frame>
    );
  }

  return (
    <Frame tone="good" title="Admit">
      <div className="text-left">
        <div className="font-display text-2xl text-[var(--ink)]">{result.showTitle}</div>
        <div className="text-sm text-[var(--muted)]">{result.venueName}</div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="text-[var(--muted)]">Holder</div>
          <div>{result.holderName}</div>
          <div className="text-[var(--muted)]">Seats</div>
          <div className="font-mono">{result.seats.join(", ")}</div>
          <div className="text-[var(--muted)]">Reference</div>
          <div className="font-mono">{result.bookingRef}</div>
        </div>
      </div>
    </Frame>
  );
}

function Frame({ tone, title, children }: { tone: "good" | "warn" | "bad" | "neutral"; title: string; children: React.ReactNode }) {
  const color = { good: "#2f7a43", warn: "#a9701f", bad: "var(--marquee)", neutral: "var(--ink)" }[tone];
  return (
    <main className="mx-auto max-w-md px-4 py-16 text-center sm:px-6">
      <Eyebrow>Door check-in</Eyebrow>
      <div
        className="mt-4 rounded-2xl border-2 bg-white p-8"
        style={{ borderColor: color }}
      >
        <div className="font-display text-4xl" style={{ color }}>
          {title}
        </div>
        <div className="mt-3 text-[var(--muted)]">{children}</div>
      </div>
    </main>
  );
}
