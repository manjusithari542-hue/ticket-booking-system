import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Runs before any test module is imported. Loads .env, then points DATABASE_URL
 * at the isolated TEST_DATABASE_URL so every service under test talks to the
 * throwaway test database — never app data.
 */
const envPath = resolve(process.cwd(), ".env");
const loader = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile;
if (existsSync(envPath) && typeof loader === "function") {
  loader(envPath);
}

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set; cannot run tests safely");
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
(process.env as Record<string, string>).NODE_ENV = "test";
