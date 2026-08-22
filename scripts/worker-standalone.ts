import "@/lib/bootstrap-env";
import { env } from "@/lib/env";
import { log } from "@/lib/logger";
import { runReaperOnce } from "@/server/holds/reaper";
import { runOutboxOnce } from "@/server/outbox/worker";
import { expireOffersOnce } from "@/server/waitlist/expire-offers";

/**
 * Standalone background worker for hosts where RUN_BACKGROUND_WORKERS=false
 * (e.g. a serverless web tier). Runs the reaper, the outbox, and the waitlist
 * offer-expiry cascade on their intervals. Keep exactly one of these running.
 */
log.info("standalone_worker_started", {
  reaperMs: env.REAPER_INTERVAL_MS,
  outboxMs: env.OUTBOX_WORKER_INTERVAL_MS,
});

const guard = (name: string, fn: () => Promise<unknown>) => () =>
  fn().catch((e) => log.error(`${name}_failed`, { message: e instanceof Error ? e.message : String(e) }));

setInterval(guard("reaper", runReaperOnce), env.REAPER_INTERVAL_MS);
setInterval(guard("offers", expireOffersOnce), env.REAPER_INTERVAL_MS);
setInterval(guard("outbox", () => runOutboxOnce()), env.OUTBOX_WORKER_INTERVAL_MS);

// Keep the process alive.
setInterval(() => {}, 1 << 30);
