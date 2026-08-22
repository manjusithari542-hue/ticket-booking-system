import { Prisma, PrismaClient } from "@prisma/client";
import { AppError, Errors, PgError } from "@/lib/errors";

/**
 * Prisma client singleton. In dev, Next's hot reload would otherwise spawn a new
 * client per reload and exhaust connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export { Prisma };

/**
 * Run work inside a transaction with a short lock_timeout and statement_timeout.
 *
 * These are set with SET LOCAL so they apply only to THIS transaction — a global
 * statement_timeout would also kill long-lived SSE/analytics work, which we do
 * not want. A pathological seat request therefore fails fast (freeing the
 * connection) instead of piling up blocked transactions.
 */
export async function criticalTx<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  opts: { lockTimeoutMs?: number; statementTimeoutMs?: number } = {},
): Promise<T> {
  const lockMs = opts.lockTimeoutMs ?? 3000;
  const stmtMs = opts.statementTimeoutMs ?? 5000;
  return prisma.$transaction(
    async (tx) => {
      // SET LOCAL is scoped to this transaction and reverts on commit/rollback.
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${lockMs}ms'`);
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '${stmtMs}ms'`);
      return fn(tx);
    },
    // maxWait is the time to acquire a pooled connection before erroring; kept
    // generous so the 100-parallel concurrency proofs queue rather than fail.
    { maxWait: 10_000, timeout: stmtMs + 2000 },
  );
}

/** Map raw Postgres errors to domain errors so callers can react cleanly. */
export function translatePgError(err: unknown): AppError | undefined {
  // Prisma known request errors carry the SQLSTATE in meta.code for P2010/raw,
  // and P2002 for unique violations.
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return Errors.conflict("A uniqueness constraint was violated", {
        target: (err.meta as { target?: unknown } | undefined)?.target,
      });
    }
    const pgCode =
      (err.meta as { code?: string } | undefined)?.code ??
      (typeof err.meta === "object" && err.meta && "code" in err.meta
        ? (err.meta as { code?: string }).code
        : undefined);
    if (pgCode === PgError.DEADLOCK_DETECTED) {
      return Errors.lockTimeout("Deadlock detected; please retry", { pgCode: PgError.DEADLOCK_DETECTED });
    }
    if (pgCode === PgError.LOCK_NOT_AVAILABLE || pgCode === PgError.QUERY_CANCELED) {
      return Errors.lockTimeout("The system is busy; please retry", { pgCode });
    }
  }
  // Raw query errors surface the SQLSTATE in the message.
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes(PgError.DEADLOCK_DETECTED)) {
    return Errors.lockTimeout("Deadlock detected; please retry", { pgCode: PgError.DEADLOCK_DETECTED });
  }
  if (msg.includes(PgError.LOCK_NOT_AVAILABLE)) return Errors.lockTimeout("The system is busy; please retry", { pgCode: PgError.LOCK_NOT_AVAILABLE });
  if (msg.includes(PgError.QUERY_CANCELED)) return Errors.lockTimeout("The system is busy; please retry", { pgCode: PgError.QUERY_CANCELED });
  if (msg.includes(PgError.UNIQUE_VIOLATION)) return Errors.conflict("A uniqueness constraint was violated");
  return undefined;
}
