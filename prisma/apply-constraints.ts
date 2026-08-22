import "@/lib/bootstrap-env";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { prisma } from "@/lib/db";

/**
 * Applies prisma/constraints.sql — the raw SQL guarantees Prisma cannot express
 * (partial unique indexes, CHECKs). Runs after `prisma db push`. Idempotent.
 *
 * Prisma's extended query protocol rejects multiple statements per call, so we
 * split the file into individual statements, honouring `$$ ... $$` dollar-quoted
 * blocks (which legitimately contain semicolons).
 */
function splitSql(input: string): string[] {
  const noComments = input
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("--");
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join("\n");

  const statements: string[] = [];
  let buf = "";
  let inDollar = false;
  for (let i = 0; i < noComments.length; i++) {
    if (noComments.slice(i, i + 2) === "$$") {
      inDollar = !inDollar;
      buf += "$$";
      i++;
      continue;
    }
    const ch = noComments[i]!;
    if (ch === ";" && !inDollar) {
      if (buf.trim()) statements.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) statements.push(buf.trim());
  return statements;
}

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
