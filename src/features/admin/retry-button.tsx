"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function RetryButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch(`/api/admin/outbox/${id}/retry`, { method: "POST" });
        router.refresh();
        setBusy(false);
      }}
      className="rounded-md border border-[var(--line)] px-2.5 py-1 text-xs hover:border-[var(--marquee)] disabled:opacity-50"
    >
      {busy ? "Retrying…" : "Retry"}
    </button>
  );
}
