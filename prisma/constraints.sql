-- ─────────────────────────────────────────────────────────────────────────────
-- Raw SQL guarantees that Prisma's schema language cannot express.
-- Applied by prisma/apply-constraints.ts after `prisma db push`.
-- Every statement is idempotent (IF NOT EXISTS) so it is safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

-- The no-oversell guarantee, at the database layer.
--
-- ShowSeat already has UNIQUE(showId, seatId): exactly one row per seat per
-- show. This partial unique index reinforces the invariant by making it
-- physically impossible for a seat to carry two *live* claims (HELD or BOOKED).
-- With one row per seat it is belt-and-suspenders — the operative guarantee is
-- UNIQUE(showId, seatId) + FOR UPDATE row locks in one transaction — but it
-- states the intent in the schema and would catch a future refactor that ever
-- allowed a second claim row.
CREATE UNIQUE INDEX IF NOT EXISTS one_live_claim_per_seat
  ON "ShowSeat" ("showId", "seatId")
  WHERE status IN ('HELD', 'BOOKED');

-- A user may sit in a (show, category) queue at most once *while active*.
-- Partial (not a plain UNIQUE) so that after WITHDRAWN/EXPIRED/CONVERTED they
-- are allowed to rejoin — a plain unique would bar that forever.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_waitlist_per_user
  ON "WaitlistEntry" ("showId", "categoryId", "userId")
  WHERE status IN ('WAITING', 'OFFERED');

-- A given seat can be reserved against at most one waitlist entry at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_offer_reservation_per_seat
  ON "ShowSeat" ("id")
  WHERE "reservedForEntryId" IS NOT NULL;

-- Sanity: a BOOKED seat must never carry hold state (would confuse the TTL
-- predicate). Enforced as a CHECK so bad application code cannot persist it.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'showseat_booked_has_no_hold'
  ) THEN
    ALTER TABLE "ShowSeat"
      ADD CONSTRAINT showseat_booked_has_no_hold
      CHECK (status <> 'BOOKED' OR ("heldUntil" IS NULL AND "holdToken" IS NULL));
  END IF;
END $$;
