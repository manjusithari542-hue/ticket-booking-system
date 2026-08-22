import { prisma } from "@/lib/db";
import { subscribeShow } from "@/server/realtime/bus";
import { currentVersion, eventsSince } from "@/server/realtime/seat-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/shows/:id/stream — Server-Sent Events.
 *
 * Emits DIFFS, never the whole map: `data: { v, changes: [{ seatId, status }] }`,
 * each carrying a monotonic version `v` (the SeatEvent BigInt id) as the SSE
 * `id:` field. On reconnect the browser replays Last-Event-ID automatically and
 * we resend everything since then, so a dropped connection self-heals. A 20s
 * heartbeat comment keeps proxies from killing an idle connection.
 *
 * SSE (one-way push) + native EventSource reconnect is exactly right here; there
 * is no need for WebSockets.
 */
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const { id: showId } = await ctx.params;
  if ((await prisma.show.count({ where: { id: showId } })) === 0) {
    return new Response("Not found", { status: 404 });
  }

  const url = new URL(req.url);
  const lastEventHeader = req.headers.get("last-event-id") ?? url.searchParams.get("v");
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        }
      };

      // Where to resume from: the client's Last-Event-ID, else "now" (the client
      // already has the full map at the current version and wants only new diffs).
      const current = await currentVersion(showId);
      let lastV = 0n;
      try {
        lastV = lastEventHeader ? BigInt(lastEventHeader) : BigInt(current);
      } catch {
        lastV = BigInt(current);
      }

      send("retry: 3000\n\n");
      send(`event: hello\ndata: ${JSON.stringify({ v: current })}\nid: ${current}\n\n`);

      // Serialise flushes so concurrent bus wakeups don't race lastV.
      let flushing = false;
      let again = false;
      const flush = async () => {
        if (flushing) {
          again = true;
          return;
        }
        flushing = true;
        try {
          for (;;) {
            const events = await eventsSince(showId, lastV, 500);
            if (events.length === 0) break;
            const changes = events.map((e) => ({ seatId: e.seatId, status: e.status }));
            const maxId = events[events.length - 1]!.id;
            lastV = maxId;
            send(`data: ${JSON.stringify({ v: maxId.toString(), changes })}\nid: ${maxId.toString()}\n\n`);
            if (events.length < 500) break;
          }
        } finally {
          flushing = false;
          if (again) {
            again = false;
            void flush();
          }
        }
      };

      await flush(); // replay anything the client missed since Last-Event-ID
      const unsubscribe = subscribeShow(showId, () => void flush().catch(() => {}));
      const heartbeat = setInterval(() => send(": ping\n\n"), 20_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no", // disable proxy buffering (nginx)
    },
  });
}
