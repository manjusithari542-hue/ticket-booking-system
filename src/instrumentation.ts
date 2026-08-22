/**
 * Next.js server-startup hook. `register()` runs in every runtime, so the
 * node-only worker bootstrap lives in a separate module imported ONLY under the
 * nodejs-runtime check. Next replaces process.env.NEXT_RUNTIME per bundle, so
 * the edge bundle dead-code-eliminates the import and never sees node:crypto etc.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
