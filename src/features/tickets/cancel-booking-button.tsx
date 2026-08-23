"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function CancelBookingButton({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/bookings/${bookingId}/cancel`, { method: "POST" });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      router.refresh();
      setConfirming(false);
    } else {
      setError(body?.error?.message ?? "Could not cancel.");
    }
  };

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        className="h-10 rounded-md border border-[color-mix(in_srgb,var(--marquee)_40%,transparent)] px-4 text-sm text-[var(--marquee)] hover:bg-[color-mix(in_srgb,var(--marquee)_8%,transparent)]"
      >
        Cancel booking
      </button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="text-sm text-[var(--muted)]">Cancel and release these seats? If there’s a waitlist, they’re offered on.</div>
      <div className="flex gap-2">
        <button onClick={cancel} disabled={busy} className="h-10 rounded-md bg-[var(--marquee)] px-4 text-sm text-white hover:bg-[#9d1026] disabled:opacity-50">
          {busy ? "Cancelling…" : "Yes, cancel"}
        </button>
        <button onClick={() => setConfirming(false)} className="h-10 rounded-md border border-[var(--line)] px-4 text-sm">
          Keep it
        </button>
      </div>
      {error ? <div className="text-sm text-[var(--marquee)]">{error}</div> : null}
    </div>
  );
}
