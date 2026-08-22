"use client";
import { useEffect, useRef, useState } from "react";

export type SeatDiff = { seatId: string; status: "AVAILABLE" | "HELD" | "BOOKED" };
export type StreamStatus = "connecting" | "live" | "polling";

/**
 * Subscribe to a show's seat stream.
 *
 *  • EventSource consumes versioned diffs and auto-reconnects (replaying
 *    Last-Event-ID), so brief drops self-heal with no page refresh.
 *  • After 3 consecutive failures we fall back to 5s polling of the full map,
 *    and periodically try to restore the live stream.
 *  • `onSnapshot` refetches the full map (polling / recovery) and returns the
 *    fresh version so a restored stream resumes from the right point.
 */
export function useSeatStream(opts: {
  showId: string;
  initialVersion: string;
  onDiff: (changes: SeatDiff[]) => void;
  onSnapshot?: () => Promise<string | void>;
  enabled?: boolean;
}): StreamStatus {
  const { showId, initialVersion, enabled = true } = opts;
  const [status, setStatus] = useState<StreamStatus>("connecting");

  const versionRef = useRef(initialVersion);
  const onDiffRef = useRef(opts.onDiff);
  const onSnapRef = useRef(opts.onSnapshot);
  onDiffRef.current = opts.onDiff;
  onSnapRef.current = opts.onSnapshot;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reopenTimer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let stopped = false;

    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      if (reopenTimer) clearTimeout(reopenTimer);
      pollTimer = reopenTimer = null;
    };

    const startPolling = () => {
      if (pollTimer) return;
      setStatus("polling");
      pollTimer = setInterval(async () => {
        const v = await onSnapRef.current?.();
        if (typeof v === "string") versionRef.current = v;
      }, 5000);
      // Periodically attempt to restore the live stream.
      reopenTimer = setTimeout(() => {
        stopPolling();
        connect();
      }, 30_000);
    };

    const connect = () => {
      if (stopped) return;
      setStatus("connecting");
      es = new EventSource(`/api/shows/${showId}/stream?v=${encodeURIComponent(versionRef.current)}`);
      es.addEventListener("hello", () => {
        failures = 0;
        setStatus("live");
      });
      es.onmessage = (ev) => {
        failures = 0;
        setStatus("live");
        try {
          const data = JSON.parse(ev.data) as { v?: string; changes?: SeatDiff[] };
          if (data.v) versionRef.current = String(data.v);
          if (Array.isArray(data.changes)) onDiffRef.current(data.changes);
        } catch {
          /* ignore malformed frame */
        }
      };
      es.onerror = () => {
        setStatus("connecting");
        failures += 1;
        if (failures >= 3) {
          es?.close();
          es = null;
          startPolling(); // give up on SSE for now, poll instead
        }
        // otherwise EventSource reconnects on its own (retry: 3000)
      };
    };

    connect();
    return () => {
      stopped = true;
      es?.close();
      stopPolling();
    };
  }, [showId, enabled]);

  return status;
}
