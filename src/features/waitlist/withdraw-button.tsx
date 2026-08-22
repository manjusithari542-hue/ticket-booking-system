"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function WithdrawButton({ entryId }: { entryId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch(`/api/waitlist/${entryId}`, { method: "DELETE" });
        router.refresh();
      }}
      className="text-sm text-[var(--muted)] hover:text-[var(--marquee)] disabled:opacity-50"
    >
      {busy ? "Leaving…" : "Leave"}
    </button>
  );
}
