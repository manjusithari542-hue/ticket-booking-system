import { execSync } from "node:child_process";

/** Runs all concurrency proofs in sequence; non-zero exit if any fails. */
const scripts = ["single-seat", "multi-seat", "ttl-race"];
let failed = false;

for (const s of scripts) {
  try {
    execSync(`npx tsx scripts/concurrency/${s}.ts`, { stdio: "inherit" });
  } catch {
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
