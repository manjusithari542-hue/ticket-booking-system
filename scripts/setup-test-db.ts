import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitSql } from "@/lib/sql";

/**
 * Prepares the isolated test database: push the schema, then apply the raw
 * constraints. Invoked by `npm test` before Vitest runs. Runs entirely against
 * TEST_DATABASE_URL so app data is never touched.
 */
const loader = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile;
if (existsSync(".env") && typeof loader === "function") loader(".env");

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  console.error("TEST_DATABASE_URL is not set");
  process.exit(1);
}

// Point every downstream tool (prisma CLI, the client below) at the test DB.
process.env.DATABASE_URL = testUrl;
(process.env as Record<string, string>).NODE_ENV = "test";

async function main() {
  execSync("npx prisma db push --skip-generate --accept-data-loss", { stdio: "inherit" });

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  const sql = readFileSync(resolve("prisma/constraints.sql"), "utf8");
  for (const stmt of splitSql(sql)) await prisma.$executeRawUnsafe(stmt);

  // Start every test run from a clean slate so suites are deterministic and
  // independent of data left by previous runs.
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "SeatEvent","BookingSeat","Booking","WaitlistEntry","ShowSeat",
      "ShowCategoryPrice","Show","Seat","SeatCategory","SeatLayout","Venue",
      "OutboxEvent","IdempotencyKey","AuditLog","User"
    RESTART IDENTITY CASCADE
  `);
  await prisma.$disconnect();
  // eslint-disable-next-line no-console
  console.log("✓ test database ready (clean)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
