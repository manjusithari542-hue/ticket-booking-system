"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toMinor } from "@/lib/money";
import { Button, Field, Input } from "@/components/ui";

type Venue = {
  id: string;
  name: string;
  layouts: { id: string; name: string }[];
  categories: { id: string; name: string }[];
};

export function CreateShowForm({ venues }: { venues: Venue[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"MOVIE" | "CONCERT">("MOVIE");
  const [description, setDescription] = useState("");
  const [venueId, setVenueId] = useState(venues[0]?.id ?? "");
  const venue = useMemo(() => venues.find((v) => v.id === venueId), [venues, venueId]);
  const [layoutId, setLayoutId] = useState(venues[0]?.layouts[0]?.id ?? "");
  const [startsAt, setStartsAt] = useState("");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onVenue = (id: string) => {
    setVenueId(id);
    const v = venues.find((x) => x.id === id);
    setLayoutId(v?.layouts[0]?.id ?? "");
    setPrices({});
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!startsAt) return setError("Pick a date and time.");
    const priceList = (venue?.categories ?? [])
      .filter((c) => prices[c.id] && prices[c.id]!.trim() !== "")
      .map((c) => ({ categoryId: c.id, priceMinor: toMinor(prices[c.id]!) }));
    if (priceList.length === 0) return setError("Set a price for at least one category.");

    setBusy(true);
    const res = await fetch("/api/shows", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title,
        kind,
        description: description || undefined,
        venueId,
        layoutId,
        startsAt: new Date(startsAt).toISOString(),
        posterHue: Math.floor(Math.random() * 360),
        prices: priceList,
      }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) router.push(`/shows/${body.showId}`);
    else setError(body?.error?.message ?? "Could not create the show.");
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Dune: Part Two" />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Type">
          <select value={kind} onChange={(e) => setKind(e.target.value as "MOVIE" | "CONCERT")} className="h-10 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm">
            <option value="MOVIE">Movie</option>
            <option value="CONCERT">Concert</option>
          </select>
        </Field>
        <Field label="Date & time">
          <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
        </Field>
      </div>

      <Field label="Description" hint="Optional">
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Venue">
          <select value={venueId} onChange={(e) => onVenue(e.target.value)} className="h-10 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm">
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Seat layout">
          <select value={layoutId} onChange={(e) => setLayoutId(e.target.value)} className="h-10 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm">
            {venue?.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div>
        <div className="mb-1.5 text-sm font-medium">Pricing per category</div>
        <div className="space-y-2">
          {venue?.categories.map((c) => (
            <div key={c.id} className="flex items-center gap-3">
              <span className="w-28 text-sm">{c.name}</span>
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--muted)]">₹</span>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={prices[c.id] ?? ""}
                  onChange={(e) => setPrices((p) => ({ ...p, [c.id]: e.target.value }))}
                  className="pl-7"
                  placeholder="0"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {error ? <p className="text-sm text-[var(--marquee)]">{error}</p> : null}
      <Button type="submit" disabled={busy}>
        {busy ? "Creating…" : "Create show"}
      </Button>
    </form>
  );
}
