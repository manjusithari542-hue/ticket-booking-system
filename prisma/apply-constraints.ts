import "@/lib/bootstrap-env";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { prisma } from "@/lib/db";
import { splitSql } from "@/lib/sql";

/**
 * Applies prisma/constraints.sql — the raw SQL guarantees Prisma cannot express
 * (partial unique indexes, CHECKs). Runs after `prisma db push`. Idempotent.
 */
async function main() {
  const sql = readFileSync(resolve(process.cwd(), "prisma/constraints.sql"), "utf8");
  const statements = splitSql(sql);
  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
  }
  // eslint-disable-next-line no-console
  console.log(`✓ Applied ${statements.length} raw SQL constraint statement(s).`);
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("Failed to apply constraints:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
