import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(process.cwd(), "src"),
      // `server-only` ships a client build that throws on import; under Vitest
      // (node) there is no client bundle to guard, so stub it out.
      "server-only": resolve(process.cwd(), "test/setup/empty-module.ts"),
    },
  },
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./test/setup/vitest.setup.ts"],
    // Integration tests share one Postgres test DB; run serially to avoid
    // cross-file interference. Each test isolates its own data by unique ids.
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
