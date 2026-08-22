"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui";
import { SeatMap } from "./seat-map";
import { useSeatStream, type SeatDiff } from "./use-seat-stream";
import type { Category, Seat, SeatMapData } from "./types";

type Phase = "browsing" | "holding" | "held" | "booking" | "expired";
type Banner = { kind: "seats-taken" | "expired" | "error"; message: string } | null;

const randomKey = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  let body: any = null;
  try { body = await res.json(); } catch { /* no body */ }
  return { ok: res.ok, status: res.status, body };
}

export function ShowRoom({ data, viewer }: { data: SeatMapData; viewer: { id: string; name: string } | null }) {
  const router = useRouter();
  const orderRef = useRef(data.seats.map((s) => s.seatId));
  const [seatsById, setSeatsById] = useState<Map<string, Seat>>(() => new Map(data.seats.map((s) => [s.seatId, s])));
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [phase, setPhase] = useState<Phase>("browsing");
  const [hold, setHold] = useState<{ token: string; expiresAt: number; seatIds: string[]; canExtend: boolean } | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [banner, setBanner] = useState<Banner>(null);
  const [shaken, setShaken] = useState<Set<string>>(new Set());

  const seats = useMemo(() => orderRef.current.map((id) => seatsById.get(id)!).filter(Boolean), [seatsById]);
  const selectedSeats = useMemo(() => [...selection].map((id) => seatsById.get(id)).filter(Boolean) as Seat[], [selection, seatsById]);
  const totalMinor = selectedSeats.reduce((a, s) => a + s.priceMinor, 0);
  const holdTtlMs = data.ttlSeconds * 1000;
  const holdFraction = hold ? remainingMs / holdTtlMs : 0;
  const viewerInitials = viewer ? viewer.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() : "";

  const shake = useCallback((ids: string[]) => {
    setShaken(new Set(ids));
    setTimeout(() => setShaken(new Set()), 260);
  }, []);

  // ── Live updates ─────────────────────────────────────────────────────────
  const applyDiffs = useCallback(
    (changes: SeatDiff[]) => {
      setSeatsById((prev) => {
        const next = new Map(prev);
        const lost: string[] = [];
        for (const c of changes) {
          const seat = next.get(c.seatId);
          if (!seat) continue;
          const mineHeld = hold?.seatIds.includes(c.seatId) ?? false;
          const mine = c.status === "HELD" ? mineHeld : c.status === "BOOKED" ? seat.mine && mineHeld : false;
          next.set(c.seatId, { ...seat, status: c.status, mine, heldByOffer: false });
          if (c.status !== "AVAILABLE" && !mineHeld && selection.has(c.seatId)) lost.push(c.seatId);
        }
        if (lost.length) {
          setSelection((sel) => {
            const s = new Set(sel);
            for (const id of lost) s.delete(id);
            return s;
          });
          shake(lost);
        }
        return next;
      });
    },
    [hold, selection, shake],
  );

  const refetch = useCallback(async () => {
    const { ok, body } = await api(`/api/shows/${data.show.id}/seats`);
    if (ok && body?.seats) {
      orderRef.current = body.seats.map((s: Seat) => s.seatId);
      setSeatsById(new Map(body.seats.map((s: Seat) => [s.seatId, s])));
      return String(body.version);
    }
  }, [data.show.id]);

  const streamStatus = useSeatStream({
    showId: data.show.id,
    initialVersion: data.version,
    onDiff: applyDiffs,
    onSnapshot: refetch,
  });

  // ── Countdown ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== "held" || !hold) return;
    const tick = () => {
      const ms = hold.expiresAt - Date.now();
      setRemainingMs(ms);
      if (ms <= 0) {
        setPhase("expired");
        setBanner({ kind: "expired", message: "Your hold expired. The seats were released." });
        setSeatsById((prev) => {
          const next = new Map(prev);
          for (const id of hold.seatIds) {
            const s = next.get(id);
            if (s && s.mine) next.set(id, { ...s, status: "AVAILABLE", mine: false });
          }
          return next;
        });
        setSelection(new Set());
        setHold(null);
      }
    };
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [phase, hold]);

  // ── Actions ─────────────────────────────────────────────────────────────────
  const toggle = (seatId: string) => {
    if (phase !== "browsing") return;
    setBanner(null);
    setSelection((prev) => {
      const s = new Set(prev);
      if (s.has(seatId)) s.delete(seatId);
      else if (s.size < 10) s.add(seatId);
      return s;
    });
  };

  const requireLogin = () => {
    router.push(`/login?next=${encodeURIComponent(`/shows/${data.show.id}`)}`);
  };

  const doHold = async () => {
    if (!viewer) return requireLogin();
    if (selection.size === 0) return;
    setPhase("holding");
    setBanner(null);
    const seatIds = [...selection];
    const { ok, status, body } = await api("/api/holds", {
      method: "POST",
      headers: { "Idempotency-Key": randomKey() },
      body: JSON.stringify({ showId: data.show.id, seatIds }),
    });
    if (ok) {
      const expiresAt = new Date(body.expiresAt).getTime();
      setHold({ token: body.holdToken, expiresAt, seatIds, canExtend: true });
      setRemainingMs(expiresAt - Date.now());
      setSeatsById((prev) => {
        const next = new Map(prev);
        for (const id of seatIds) {
          const s = next.get(id);
          if (s) next.set(id, { ...s, status: "HELD", mine: true });
        }
        return next;
      });
      setPhase("held");
    } else if (status === 409 && body?.error?.code === "SEATS_TAKEN") {
      const taken: string[] = body.error.details?.unavailable ?? [];
      setSeatsById((prev) => {
        const next = new Map(prev);
        for (const id of taken) {
          const s = next.get(id);
          if (s) next.set(id, { ...s, status: "HELD", mine: false });
        }
        return next;
      });
      shake(taken);
      setSelection((prev) => {
        const s = new Set(prev);
        for (const id of taken) s.delete(id);
        return s;
      });
      setBanner({ kind: "seats-taken", message: `${taken.length} seat${taken.length > 1 ? "s were" : " was"} just taken. Your other seats are kept.` });
      setPhase("browsing");
    } else {
      setBanner({ kind: "error", message: body?.error?.message ?? "Could not hold those seats." });
      setPhase("browsing");
    }
  };

  const doBook = async () => {
    if (!hold) return;
    setPhase("booking");
    const { ok, status, body } = await api("/api/bookings", {
      method: "POST",
      headers: { "Idempotency-Key": randomKey() },
      body: JSON.stringify({ holdToken: hold.token }),
    });
    if (ok) {
      router.push(`/booking/${body.bookingId}?justBooked=1`);
    } else if (status === 410) {
      setPhase("expired");
      setBanner({ kind: "expired", message: "Your hold expired before checkout completed." });
      setHold(null);
    } else {
      setPhase("held");
      setBanner({ kind: "error", message: body?.error?.message ?? "Booking failed. Please try again." });
    }
  };

  const doRelease = async () => {
    if (!hold) return;
    const token = hold.token;
    const seatIds = hold.seatIds;
    setHold(null);
    setPhase("browsing");
    setSelection(new Set());
    setSeatsById((prev) => {
      const next = new Map(prev);
      for (const id of seatIds) {
        const s = next.get(id);
        if (s && s.mine) next.set(id, { ...s, status: "AVAILABLE", mine: false });
      }
      return next;
    });
    await api(`/api/holds/${token}`, { method: "DELETE" });
  };

  const doExtend = async () => {
    if (!hold) return;
    const { ok, body } = await api(`/api/holds/${hold.token}/extend`, { method: "POST" });
    if (ok) {
      const expiresAt = new Date(body.expiresAt).getTime();
      setHold({ ...hold, expiresAt, canExtend: false });
      setRemainingMs(expiresAt - Date.now());
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      {/* The house */}
      <div className="auditorium rounded-xl p-4 sm:p-6">
        <div className="mb-3 flex items-center justify-between">
          <StreamIndicator status={streamStatus} />
          <Legend />
        </div>
        <SeatMap
          seats={seats}
          selection={selection}
          onToggle={toggle}
          disabledSelect={phase !== "browsing"}
          shaken={shaken}
          viewerId={viewer?.id ?? null}
          viewerInitials={viewerInitials}
          holdFraction={holdFraction}
        />
      </div>

      {/* Front of house — checkout */}
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <CheckoutPanel
          categories={data.categories}
          selectedSeats={selectedSeats}
          totalMinor={totalMinor}
          currency={data.categories[0]?.currency ?? "INR"}
          phase={phase}
          remainingMs={remainingMs}
          ttlMs={holdTtlMs}
          canExtend={hold?.canExtend ?? false}
          banner={banner}
          onHold={doHold}
          onBook={doBook}
          onRelease={doRelease}
          onExtend={doExtend}
          isAuthed={!!viewer}
        />
      </aside>
    </div>
  );
}

function StreamIndicator({ status }: { status: "connecting" | "live" | "polling" }) {
  const map = {
    live: { label: "Live", color: "#4ea865" },
    connecting: { label: "Connecting…", color: "#e9b84c" },
    polling: { label: "Reconnecting…", color: "#c98b3a" },
  } as const;
  const s = map[status];
  return (
    <span className="flex items-center gap-2 text-xs text-[var(--dim)]">
      <span className="relative flex h-2 w-2">
        {status === "live" && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: s.color }} />
        )}
        <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: s.color }} />
      </span>
      {s.label}
    </span>
  );
}

function Legend() {
  const items = [
    { label: "Available", cls: "border border-[var(--seat-stroke)]" },
    { label: "Selected", cls: "bg-[var(--gild)] ring-1 ring-[var(--seat-ring)]" },
    { label: "Held", cls: "hatch border border-[var(--hair)]" },
    { label: "Booked", cls: "bg-[var(--seat-booked)]" },
  ];
  return (
    <div className="hidden items-center gap-3 text-[11px] text-[var(--dim)] sm:flex">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className={cn("h-3 w-3 rounded-[3px]", i.cls)} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function CheckoutPanel(props: {
  categories: Category[];
  selectedSeats: Seat[];
  totalMinor: number;
  currency: string;
  phase: Phase;
  remainingMs: number;
  ttlMs: number;
  canExtend: boolean;
  banner: Banner;
  onHold: () => void;
  onBook: () => void;
  onRelease: () => void;
  onExtend: () => void;
  isAuthed: boolean;
}) {
  const { selectedSeats, totalMinor, currency, phase, remainingMs, banner } = props;
  const secs = Math.max(0, Math.ceil(remainingMs / 1000));
  const mm = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, "0");
  const urgent = secs <= 60;

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] p-5">
      <div className="mb-1 eyebrow">Your selection</div>

      {props.categories.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
          {props.categories.map((c) => (
            <span key={c.id} className="font-mono">
              {c.name} {formatMoney(c.priceMinor, c.currency as "INR")}
            </span>
          ))}
        </div>
      )}

      {banner && (
        <div
          className={cn(
            "mb-4 rounded-md border px-3 py-2 text-sm",
            banner.kind === "seats-taken" && "border-[color-mix(in_srgb,var(--marquee)_35%,transparent)] bg-[color-mix(in_srgb,var(--marquee)_8%,transparent)] text-[var(--marquee)]",
            banner.kind === "expired" && "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]",
            banner.kind === "error" && "border-[color-mix(in_srgb,var(--marquee)_35%,transparent)] bg-[color-mix(in_srgb,var(--marquee)_8%,transparent)] text-[var(--marquee)]",
          )}
          role="status"
        >
          {banner.message}
        </div>
      )}

      {selectedSeats.length === 0 && phase === "browsing" ? (
        <p className="py-6 text-sm text-[var(--muted)]">Pick seats from the map to begin. Your hold starts a countdown; you can extend it once.</p>
      ) : (
        <ul className="mb-4 divide-y divide-[var(--line)]">
          {selectedSeats.map((s) => (
            <li key={s.seatId} className="flex items-center justify-between py-2 text-sm">
              <span className="font-mono">{s.label}</span>
              <span className="font-mono text-[var(--muted)]">{formatMoney(s.priceMinor, s.currency as "INR")}</span>
            </li>
          ))}
        </ul>
      )}

      {selectedSeats.length > 0 && (
        <div className="mb-4 flex items-center justify-between border-t border-[var(--line)] pt-3">
          <span className="text-sm text-[var(--muted)]">Total</span>
          <span className="font-mono text-lg font-semibold">{formatMoney(totalMinor, currency as "INR")}</span>
        </div>
      )}

      {/* Countdown bar when held */}
      {(phase === "held" || phase === "booking") && (
        <div className={cn("mb-4 rounded-md border px-3 py-2.5", urgent ? "border-[var(--marquee)] bg-[color-mix(in_srgb,var(--marquee)_8%,transparent)]" : "border-[var(--line)] bg-[var(--paper)]")}>
          <div className="flex items-center justify-between">
            <span className={cn("text-sm", urgent ? "font-medium text-[var(--marquee)]" : "text-[var(--muted)]")}>
              {urgent ? "Hurry — seats release in" : "Seats held for"}
            </span>
            <span className={cn("font-mono text-lg tabular", urgent && "text-[var(--marquee)]")}>{mm}:{ss}</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--line)]">
            <div
              className="h-full rounded-full transition-[width] duration-1000 ease-linear"
              style={{ width: `${Math.max(0, Math.min(100, (remainingMs / props.ttlMs) * 100))}%`, background: urgent ? "var(--marquee)" : "var(--gild)" }}
            />
          </div>
        </div>
      )}

      {/* Actions per phase */}
      <div className="flex flex-col gap-2">
        {phase === "browsing" && (
          <button
            disabled={selectedSeats.length === 0}
            onClick={props.onHold}
            className="h-11 rounded-md bg-[var(--marquee)] text-sm font-medium text-white transition-colors hover:bg-[#9d1026] disabled:opacity-40"
          >
            {props.isAuthed ? `Hold ${selectedSeats.length || ""} seat${selectedSeats.length === 1 ? "" : "s"}` : "Sign in to hold seats"}
          </button>
        )}
        {phase === "holding" && <button disabled className="h-11 rounded-md bg-[var(--marquee)] text-sm text-white opacity-70">Holding…</button>}
        {(phase === "held" || phase === "booking") && (
          <>
            <button onClick={props.onBook} disabled={phase === "booking"} className="h-11 rounded-md bg-[var(--marquee)] text-sm font-medium text-white hover:bg-[#9d1026] disabled:opacity-60">
              {phase === "booking" ? "Confirming…" : "Confirm booking"}
            </button>
            <div className="flex gap-2">
              {props.canExtend && (
                <button onClick={props.onExtend} className="h-10 flex-1 rounded-md border border-[var(--line)] text-sm hover:bg-[var(--paper)]">
                  Extend once
                </button>
              )}
              <button onClick={props.onRelease} className="h-10 flex-1 rounded-md border border-[var(--line)] text-sm text-[var(--muted)] hover:bg-[var(--paper)]">
                Release
              </button>
            </div>
          </>
        )}
        {phase === "expired" && (
          <button onClick={() => location.reload()} className="h-11 rounded-md border border-[var(--line)] text-sm hover:bg-[var(--paper)]">
            Start over
          </button>
        )}
      </div>
    </div>
  );
}
