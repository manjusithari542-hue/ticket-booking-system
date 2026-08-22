import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { createHold, extendHold, releaseHold } from "@/server/holds/service";
import { runReaperOnce } from "@/server/holds/reaper";
import { makeShowWithSeats, makeUser } from "./factory";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("holds — TTL & all-or-nothing", () => {
  it("holds a set of seats atomically and marks them HELD", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 4 });
    const user = await makeUser();
    const res = await createHold({
      userId: user.id,
      showId,
      seatIds: [seats[0]!.seatId, seats[1]!.seatId],
    });
    expect(res.seats).toHaveLength(2);
    expect(await prisma.showSeat.count({ where: { showId, status: "HELD" } })).toBe(2);
  });

  it("rejects a second hold on an already-held seat with SEATS_TAKEN (409)", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 3 });
    const a = await makeUser();
    const b = await makeUser();
    await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId] });
    await expect(
      createHold({ userId: b.id, showId, seatIds: [seats[0]!.seatId] }),
    ).rejects.toMatchObject({ code: "SEATS_TAKEN", httpStatus: 409 });
  });

  it("all-or-nothing: one taken seat rolls back the whole selection", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 4 });
    const a = await makeUser();
    const b = await makeUser();
    await createHold({ userId: a.id, showId, seatIds: [seats[1]!.seatId] });
    await expect(
      createHold({
        userId: b.id,
        showId,
        seatIds: [seats[0]!.seatId, seats[1]!.seatId, seats[2]!.seatId],
      }),
    ).rejects.toMatchObject({ code: "SEATS_TAKEN" });
    expect(await prisma.showSeat.count({ where: { showId, heldByUserId: b.id } })).toBe(0);
  });

  it("treats an expired hold as available the instant it passes — no reaper needed", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const a = await makeUser();
    const b = await makeUser();
    await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId], ttlSeconds: 1 });
    await sleep(1100);
    // Reaper has NOT run; b can still claim because heldUntil has passed.
    const res = await createHold({ userId: b.id, showId, seatIds: [seats[0]!.seatId], ttlSeconds: 60 });
    expect(res.seats).toHaveLength(1);
  });

  it("reaper normalises an expired hold back to AVAILABLE", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const a = await makeUser();
    await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId], ttlSeconds: 1 });
    await sleep(1100);
    const released = await runReaperOnce();
    expect(released).toBeGreaterThanOrEqual(1);
    const row = await prisma.showSeat.findFirst({ where: { showId, seatId: seats[0]!.seatId } });
    expect(row?.status).toBe("AVAILABLE");
    expect(row?.holdToken).toBeNull();
  });

  it("extends a hold once and refuses a second extension", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const a = await makeUser();
    const hold = await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId] });
    const ext = await extendHold({ userId: a.id, token: hold.holdToken });
    expect(new Date(ext.expiresAt).getTime()).toBeGreaterThan(Date.now());
    await expect(extendHold({ userId: a.id, token: hold.holdToken })).rejects.toMatchObject({
      code: "HOLD_ALREADY_EXTENDED",
    });
  });

  it("only the holder can release; release frees the seats", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const a = await makeUser();
    const b = await makeUser();
    const hold = await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId] });
    await expect(releaseHold({ userId: b.id, token: hold.holdToken })).rejects.toMatchObject({
      code: "NOT_HOLDER",
    });
    const rel = await releaseHold({ userId: a.id, token: hold.holdToken });
    expect(rel.released).toHaveLength(1);
    const row = await prisma.showSeat.findFirst({ where: { showId, seatId: seats[0]!.seatId } });
    expect(row?.status).toBe("AVAILABLE");
  });

  it("Idempotency-Key replays the original hold rather than creating a new one", async () => {
    const { showId, seats } = await makeShowWithSeats({ seatCount: 2 });
    const a = await makeUser();
    const key = `idem-${Date.now()}`;
    const r1 = await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId], idempotencyKey: key });
    const r2 = await createHold({ userId: a.id, showId, seatIds: [seats[0]!.seatId], idempotencyKey: key });
    expect(r2.holdToken).toBe(r1.holdToken);
    expect(r2.replayed).toBe(true);
  });
});
