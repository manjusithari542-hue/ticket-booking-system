import { env } from "@/lib/env";
import { log } from "@/lib/logger";
import { runReaperOnce } from "@/server/holds/reaper";
import { runOutboxOnce } from "@/server/outbox/worker";
import { expireOffersOnce } from "@/server/waitlist/expire-offers";

/**
 * In-process scheduler for the reaper (and, from later phases, the outbox worker
 * and offer-expiry cascade). Booted from instrumentation.ts on a long-lived
 * server — the reason the brief mandates Render/Railway over Vercel: a reliable
 * in-process interval and long-lived SSE connections both need a real process.
 *
 * Guarded on globalThis so Next's dev hot-reload cannot start it twice.
 */
const g = globalThis as unknown as { __schedulerTimers?: NodeJS.Timeout[] };

function every(ms: number, name: string, fn: () => Promise<unknown>): NodeJS.Timeout {
  const t = setInterval(() => {
    fn().catch((e) => log.error(`${name}_failed`, { message: e instanceof Error ? e.message : String(e) }));
  }, ms);
  // Don't keep the process alive solely for the timer.
  if (typeof t.unref === "function") t.unref();
  return t;
}

export function startScheduler(): void {
  if (g.__schedulerTimers) return;
  const timers: NodeJS.Timeout[] = [];

  timers.push(every(env.REAPER_INTERVAL_MS, "reaper", runReaperOnce));
  timers.push(every(env.REAPER_INTERVAL_MS, "offers", expireOffersOnce));
  timers.push(every(env.OUTBOX_WORKER_INTERVAL_MS, "outbox", () => runOutboxOnce()));

  g.__schedulerTimers = timers;
  log.info("scheduler_started", {
    reaperMs: env.REAPER_INTERVAL_MS,
    outboxMs: env.OUTBOX_WORKER_INTERVAL_MS,
  });
}

export function stopScheduler(): void {
  if (!g.__schedulerTimers) return;
  for (const t of g.__schedulerTimers) clearInterval(t);
  g.__schedulerTimers = undefined;
  log.info("scheduler_stopped");
}
