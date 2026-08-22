import { cn } from "@/lib/cn";

export type StubData = {
  bookingRef: string;
  showTitle: string;
  venueName: string;
  city: string;
  whenLabel: string;
  seats: { label: string; category: string }[];
  totalLabel: string;
  status: "CONFIRMED" | "CANCELLED";
  source?: "DIRECT" | "WAITLIST_OFFER";
  qrDataUrl: string;
  scannedAt?: string | null;
};

/**
 * An actual ticket stub: warm ticket stock, a perforated tear-off carrying the
 * QR, monospace booking reference, seat + showtime set large. This is the
 * screenshot for the README.
 */
export function TicketStub({ data, animate = false }: { data: StubData; animate?: boolean }) {
  const cancelled = data.status === "CANCELLED";
  return (
    <div className={cn("mx-auto w-full max-w-3xl", animate && "stub-in")}>
      <div className="relative flex flex-col overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--stub)] shadow-[0_20px_50px_-30px_rgba(0,0,0,0.5)] sm:flex-row">
        {/* Main body */}
        <div className="relative flex-1 p-6 sm:p-8">
          <div className="h-1 w-14 rounded bg-[var(--marquee)]" />
          <div className="mt-4 flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-[0.28em] text-[var(--marquee)]">Admit one</span>
            {data.source === "WAITLIST_OFFER" ? (
              <span className="text-[11px] uppercase tracking-wide text-[var(--muted)]">via waitlist</span>
            ) : null}
          </div>
          <h2 className="mt-2 font-display text-3xl leading-tight text-[var(--ink)]">{data.showTitle}</h2>
          <div className="mt-1 text-sm text-[var(--muted)]">
            {data.venueName} · {data.city}
          </div>
          <div className="mt-1 text-sm text-[var(--ink)]">{data.whenLabel}</div>

          <div className="mt-5">
            <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Seats</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {data.seats.map((s) => (
                <span key={s.label} className="rounded-md border border-[var(--line)] bg-white px-2 py-1 font-mono text-sm">
                  {s.label}
                  <span className="ml-1 text-[10px] text-[var(--muted)]">{s.category}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="mt-5 flex items-end justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Reference</div>
              <div className="font-mono text-lg tracking-wide text-[var(--ink)]">{data.bookingRef}</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Total paid</div>
              <div className="font-mono text-lg font-semibold text-[var(--ink)]">{data.totalLabel}</div>
            </div>
          </div>

          {cancelled ? (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <span className="rotate-[-14deg] rounded border-4 border-[var(--marquee)] px-6 py-2 font-display text-4xl uppercase tracking-widest text-[var(--marquee)] opacity-80">
                Cancelled
              </span>
            </div>
          ) : null}
        </div>

        {/* Perforation seam */}
        <div className="relative hidden w-0 sm:block" aria-hidden>
          <div className="absolute inset-y-4 left-0 border-l-2 border-dashed border-[var(--line)]" />
          <div className="absolute -left-[9px] -top-[9px] h-[18px] w-[18px] rounded-full bg-[var(--paper)]" />
          <div className="absolute -left-[9px] -bottom-[9px] h-[18px] w-[18px] rounded-full bg-[var(--paper)]" />
        </div>
        <div className="relative block h-0 w-full sm:hidden" aria-hidden>
          <div className="absolute inset-x-4 top-0 border-t-2 border-dashed border-[var(--line)]" />
        </div>

        {/* Tear-off with QR */}
        <div className="flex w-full flex-col items-center justify-center gap-3 bg-[color-mix(in_srgb,var(--gild)_6%,var(--stub))] p-6 sm:w-56">
          <div className="rounded-lg border border-[var(--line)] bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.qrDataUrl} alt={`QR ticket for ${data.bookingRef}`} width={148} height={148} className={cn("block", cancelled && "opacity-30 grayscale")} />
          </div>
          <div className="text-center">
            <div className="font-mono text-xs text-[var(--ink)]">{data.bookingRef}</div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)]">
              {data.scannedAt ? "Scanned" : "Scan at entry"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
