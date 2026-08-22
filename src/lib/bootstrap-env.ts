/**
 * Side-effect module: load `.env` into process.env for standalone scripts
 * (seed, proofs, workers) run via tsx outside Next.js, which auto-loads env.
 *
 * Import this FIRST — before any module that reads process.env (e.g. @/lib/env):
 *   import "@/lib/bootstrap-env";
 *   import { prisma } from "@/lib/db";
 *
 * Uses Node's built-in loader (Node >= 20.12), so no dotenv dependency.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const candidate = resolve(process.cwd(), ".env");
const loader = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile;

if (existsSync(candidate) && typeof loader === "function") {
  try {
    loader(candidate);
  } catch {
    // Non-fatal: variables may already be present in the environment.
  }
}
