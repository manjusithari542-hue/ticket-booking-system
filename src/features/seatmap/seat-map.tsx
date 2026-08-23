"use client";
import { useMemo, useRef, useState } from "react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/cn";
import type { Seat } from "./types";

const CELL = 30; // px per grid unit
const SEAT = 26; // seat button size
const STAGE_H = 68; // headroom for the stage marker
const MARGIN_L = 26; // room for row letters

type SeatVisual = "available" | "selected" | "mine-hold" | "held-other" | "offer-other" | "booked" | "mine-booked";

function visualFor(seat: Seat, selected: boolean, viewerId: string | null): SeatVisual {
  if (seat.status === "BOOKED") return seat.mine ? "mine-booked" : "booked";
  if (seat.status === "HELD") {
    if (seat.mine) return "mine-hold";
    return seat.heldByOffer ? "offer-other" : "held-other";
  }
  return selected ? "selected" : "available";
}

export function SeatMap({
  seats,
  selection,
  onToggle,
  disabledSelect,
  shaken,
  viewerId,
  viewerInitials,
  holdFraction,
}: {
  seats: Seat[];
  selection: Set<string>;
  onToggle: (seatId: string) => void;
  disabledSelect: boolean;
  shaken: Set<string>;
  viewerId: string | null;
  viewerInitials: string;
  holdFraction: number; // 1 → full, 0 → expired (ring on my held seats)
}) {
  const [scale, setScale] = useState(1);
  const [hover, setHover] = useState<{ seat: Seat; x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const { width, height, rows } = useMemo(() => {
    let maxX = 0;
    let maxY = 0;
    const rowMap = new Map<string, number>();
    for (const s of seats) {
      maxX = Math.max(maxX, s.gridX);
      maxY = Math.max(maxY, s.gridY);
      if (!rowMap.has(s.rowLabel)) rowMap.set(s.rowLabel, s.gridY);
    }
    return {
      width: MARGIN_L + (maxX + 1) * CELL + 20,
      height: STAGE_H + (maxY + 1) * CELL + 20,
      rows: [...rowMap.entries()],
    };
  }, [seats]);

  const move = (from: Seat, dx: number, dy: number) => {
    // Nearest seat in the pressed direction (Manhattan-ish, direction-weighted).
    let best: Seat | null = null;
    let bestScore = Infinity;
    for (const s of seats) {
      const ox = s.gridX - from.gridX;
      const oy = s.gridY - from.gridY;
      if (dx !== 0 && Math.sign(ox) !== Math.sign(dx)) continue;
      if (dy !== 0 && Math.sign(oy) !== Math.sign(dy)) continue;
      if (ox === 0 && oy === 0) continue;
      const score = Math.abs(ox) * (dx ? 1 : 3) + Math.abs(oy) * (dy ? 1 : 3);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) {
      const el = canvasRef.current?.querySelector<HTMLButtonElement>(`[data-seat="${best.seatId}"]`);
      el?.focus();
    }
  };

  return (
    <div className="relative">
      {/* Controls */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-md border border-[var(--hair)] bg-[var(--panel)]/80 p-1 backdrop-blur">
        <button
          onClick={() => setScale((s) => Math.max(0.6, +(s - 0.15).toFixed(2)))}
          className="grid h-7 w-7 place-items-center rounded text-[var(--fg)] hover:bg-white/10"
          aria-label="Zoom out"
        >
          –
        </button>
        <span className="w-9 text-center text-xs tabular text-[var(--dim)]">{Math.round(scale * 100)}%</span>
        <button
          onClick={() => setScale((s) => Math.min(1.8, +(s + 0.15).toFixed(2)))}
          className="grid h-7 w-7 place-items-center rounded text-[var(--fg)] hover:bg-white/10"
          aria-label="Zoom in"
        >
          +
        </button>
      </div>

      <div ref={canvasRef} className="scroll-slim overflow-auto rounded-lg" style={{ maxHeight: "70vh" }}>
        <div style={{ width: width * scale, height: height * scale }}>
          <div
            role="grid"
            aria-label="Seat map. Use arrow keys to move between seats, Enter to select."
            style={{
              position: "relative",
              width,
              height,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            {/* Stage / screen marker */}
            <Stage width={width} kind="screen" />

            {/* Row letters */}
            {rows.map(([label, gy]) => (
              <div
                key={label}
                className="absolute grid place-items-center font-mono text-[11px] text-[var(--dim)]"
                style={{ left: 2, top: STAGE_H + gy * CELL, width: MARGIN_L - 6, height: SEAT }}
                aria-hidden
              >
                {label}
              </div>
            ))}

            {/* Seats */}
            {seats.map((seat) => {
              const selected = selection.has(seat.seatId);
              const v = visualFor(seat, selected, viewerId);
              const selectable = v === "available" || v === "selected";
              const left = MARGIN_L + seat.gridX * CELL;
              const top = STAGE_H + seat.gridY * CELL;
              return (
                <button
                  key={seat.seatId}
                  data-seat={seat.seatId}
                  role="gridcell"
                  aria-label={`Row ${seat.rowLabel}, seat ${seat.seatNumber}, ${categoryLabel(seat)}, ${formatMoney(
                    seat.priceMinor,
                    seat.currency as "INR",
                  )}, ${announce(v)}`}
                  aria-selected={selected}
                  disabled={disabledSelect && !selected ? true : !selectable}
                  tabIndex={selectable ? 0 : -1}
                  onClick={() => selectable && onToggle(seat.seatId)}
                  onMouseEnter={(e) => setHover({ seat, x: left + SEAT / 2, y: top })}
                  onMouseLeave={() => setHover(null)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") { e.preventDefault(); move(seat, 1, 0); }
                    else if (e.key === "ArrowLeft") { e.preventDefault(); move(seat, -1, 0); }
                    else if (e.key === "ArrowDown") { e.preventDefault(); move(seat, 0, 1); }
                    else if (e.key === "ArrowUp") { e.preventDefault(); move(seat, 0, -1); }
                  }}
                  className={cn("absolute", shaken.has(seat.seatId) && "animate-seat-shake")}
                  style={{ left, top, width: SEAT, height: SEAT }}
                >
                  <SeatShape visual={v} seat={seat} initials={viewerInitials} fraction={holdFraction} />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hover tooltip */}
      {hover ? (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-md border border-[var(--hair)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--fg)] shadow-lg"
          style={{ left: (MARGIN_L + hover.seat.gridX * CELL + SEAT / 2) * scale, top: (STAGE_H + hover.seat.gridY * CELL) * scale - 8 }}
        >
          <span className="font-mono">{hover.seat.label}</span> · {categoryLabel(hover.seat)} ·{" "}
          <span className="font-mono">{formatMoney(hover.seat.priceMinor, hover.seat.currency as "INR")}</span>
        </div>
      ) : null}
    </div>
  );
}

function categoryLabel(seat: Seat): string {
  return seat.accessible ? "Accessible" : "seat";
}

function announce(v: SeatVisual): string {
  switch (v) {
    case "available": return "available";
    case "selected": return "selected";
    case "mine-hold": return "held by you";
    case "held-other": return "held by someone else";
    case "offer-other": return "reserved for a waitlist offer";
    case "booked": return "booked";
    case "mine-booked": return "your booking";
  }
}

function SeatShape({
  visual,
  seat,
  initials,
  fraction,
}: {
  visual: SeatVisual;
  seat: Seat;
  initials: string;
  fraction: number;
}) {
  const base = "grid h-full w-full place-items-center rounded-[6px] text-[10px] font-mono transition-colors";
  const common = { children: seat.seatNumber } as const;
  switch (visual) {
    case "available":
      return (
        <span
          className={cn(
            base,
            "text-[var(--dim)] hover:border-[var(--stage)] hover:text-[var(--fg)]",
            seat.accessible
              ? "border-2 border-dashed border-[var(--stage)]/70" // accessible: distinct dashed outline
              : "border border-[var(--seat-stroke)]",
          )}
        >
          {common.children}
        </span>
      );
    case "selected":
      return (
        <span className={cn(base, "bg-[var(--gild)] text-[#20160a] ring-2 ring-[var(--seat-ring)] ring-offset-1 ring-offset-[var(--house)]")}>
          {common.children}
        </span>
      );
    case "mine-hold":
      return (
        <span className="relative grid h-full w-full place-items-center">
          <span className={cn(base, "bg-[var(--gild)] text-[#20160a]")}>{common.children}</span>
          <CountdownRing fraction={fraction} />
        </span>
      );
    case "held-other":
      return <span className={cn(base, "hatch border border-[var(--hair)] text-transparent")}>·</span>;
    case "offer-other":
      return <span className={cn(base, "hatch border border-[var(--stage)]/50 text-transparent")}>·</span>;
    case "booked":
      return <span className={cn(base, "bg-[var(--seat-booked)] text-[var(--seat-booked)]")}>{common.children}</span>;
    case "mine-booked":
      return (
        <span className={cn(base, "bg-[var(--stage)] text-[10px] font-semibold text-[#20160a]")}>{initials}</span>
      );
  }
}

function CountdownRing({ fraction }: { fraction: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, fraction));
  return (
    <svg className="pointer-events-none absolute inset-0" width={SEAT} height={SEAT} viewBox="0 0 32 32" aria-hidden>
      <circle
        cx="16"
        cy="16"
        r={r}
        fill="none"
        stroke="var(--seat-ring)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - clamped)}
        transform="rotate(-90 16 16)"
        style={{ transition: "stroke-dashoffset 1s linear" }}
      />
    </svg>
  );
}

function Stage({ width, kind }: { width: number; kind: "screen" | "stage" }) {
  return (
    <div className="absolute left-0 top-0" style={{ width, height: STAGE_H }}>
      <svg width={width} height={STAGE_H} viewBox={`0 0 ${width} ${STAGE_H}`} aria-hidden>
        <path
          d={`M ${MARGIN_L} 44 Q ${width / 2} 10 ${width - 20} 44`}
          fill="none"
          stroke="var(--stage)"
          strokeWidth="2.5"
          opacity="0.9"
        />
        <path
          d={`M ${MARGIN_L} 44 Q ${width / 2} 10 ${width - 20} 44 L ${width - 20} 40 Q ${width / 2} 6 ${MARGIN_L} 40 Z`}
          fill="var(--stage)"
          opacity="0.08"
        />
      </svg>
      <div
        className="absolute left-1/2 top-[14px] -translate-x-1/2 text-[11px] uppercase tracking-[0.3em] text-[var(--stage)]"
      >
        {kind === "screen" ? "Screen" : "Stage"}
      </div>
    </div>
  );
}
