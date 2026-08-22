import { EventEmitter } from "node:events";

/**
 * In-process pub/sub used to wake SSE connections the instant a show's seats
 * change. The EventEmitter is only a *signal* — subscribers re-read the
 * authoritative SeatEvent rows (with versions) from the database, so a missed
 * signal self-heals on the next read or reconnect.
 *
 * Kept on globalThis so Next's dev hot-reload doesn't spawn duplicates. On a
 * single long-lived process (Render/Railway) this is all we need; a multi-node
 * deploy would swap this for Postgres LISTEN/NOTIFY behind the same interface.
 */
const g = globalThis as unknown as { __seatBus?: EventEmitter };
export const seatBus = g.__seatBus ?? new EventEmitter();
seatBus.setMaxListeners(0);
if (process.env.NODE_ENV !== "production") g.__seatBus = seatBus;

export function publishShow(showId: string): void {
  seatBus.emit(showId);
}

export function subscribeShow(showId: string, onChange: () => void): () => void {
  seatBus.on(showId, onChange);
  return () => seatBus.off(showId, onChange);
}
