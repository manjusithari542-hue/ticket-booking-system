"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function AcceptOfferButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/offers/${token}/accept`, { method: "POST" });
    const body = await res.json().catch(() => null);
    if (res.ok) {
      router.push(`/booking/${body.bookingId}?justBooked=1`);
    } else {
      setBusy(false);
      setError(body?.error?.message ?? "This offer could not be claimed.");
    }
  };

  return (
    <div>
      <button
        onClick={accept}
        disabled={busy}
        className="h-11 w-full rounded-md bg-[var(--marquee)] text-sm font-medium text-white hover:bg-[#9d1026] disabled:opacity-60"
      >
        {busy ? "Claiming your seat…" : "Claim this seat"}
      </button>
      {error ? <p className="mt-2 text-sm text-[var(--marquee)]">{error}</p> : null}
    </div>
  );
}
