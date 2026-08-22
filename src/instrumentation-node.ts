// Node-runtime-only startup. Imported by instrumentation.ts solely when
// NEXT_RUNTIME === "nodejs", so none of its node: imports reach the edge bundle.
import { env } from "@/lib/env";
import { log } from "@/lib/logger";
import { startScheduler } from "@/server/scheduler";

if (env.RUN_BACKGROUND_WORKERS) {
  startScheduler();
} else {
  log.info("background_workers_disabled", {
    hint: "RUN_BACKGROUND_WORKERS=false — run `npm run worker` separately",
  });
}
