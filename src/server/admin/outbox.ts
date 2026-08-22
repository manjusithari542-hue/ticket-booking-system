import { prisma } from "@/lib/db";

/** Outbox health for the admin screen: status tallies + the problem queue. */
export async function outboxHealth() {
  const grouped = await prisma.outboxEvent.groupBy({ by: ["status"], _count: { _all: true } });
  const counts: Record<string, number> = { PENDING: 0, PROCESSING: 0, SENT: 0, FAILED: 0, DEAD: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;

  const problems = await prisma.outboxEvent.findMany({
    where: { status: { in: ["FAILED", "DEAD"] } },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });

  return { counts, problems };
}

/** Manual retry: reset a failed/dead event so the worker attempts it afresh. */
export async function retryOutboxEvent(id: string) {
  await prisma.outboxEvent.update({
    where: { id },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), lastError: null },
  });
}
