# PROGRESS.md

A running log of what changed and what broke, appended after each phase (per PLAN.md).

---

## Phase 0 — Foundations ✅

**Changed**
- Manual Next.js 15 + TypeScript (strict, `noUncheckedIndexedAccess`) + Tailwind scaffold; path alias `@/*`.
- `docker-compose.yml`: Postgres 16 on host port **5434** (5432/5433 were taken by another
  project's containers), with an initdb script that creates the isolated `ticketing_test` DB.
- Prisma 6 wired to Postgres; `src/lib/db.ts` exposes a client singleton and `criticalTx()`, which
  sets `SET LOCAL lock_timeout` + `statement_timeout` per transaction (never globally — a global
  statement_timeout would kill long-lived SSE work).
- Auth.js v5 credentials + bcrypt, role in the JWT; `requireRole()` / `requireUser()` server helpers.
- Error envelope `{ error: { code, message, details? } }` with stable codes; Zod boundary parsing;
  correlation-ID logging via AsyncLocalStorage.

**Check** — ⏳ role-based 403 asserted by test in Phase 2 wiring; helpers in place.

**Broke / notes**
- Docker Desktop was not running and 5433 was occupied; started Desktop and moved to 5434.

## Phase 1 — Schema and seed ✅

**Changed**
- Full Prisma schema: `User, Venue, SeatLayout, SeatCategory, Seat, Show, ShowCategoryPrice,
  ShowSeat, Booking, BookingSeat, WaitlistEntry, OutboxEvent, SeatEvent, IdempotencyKey, AuditLog`.
  Money is `Int` minor units; all timestamps `timestamptz`.
- `prisma/constraints.sql` (raw SQL migration): partial unique index `one_live_claim_per_seat`,
  `one_active_waitlist_per_user`, `one_offer_reservation_per_seat`, and a CHECK that a BOOKED seat
  carries no hold state. Applied idempotently by `prisma/apply-constraints.ts` after `db push`.
- Show creation materialises one `ShowSeat` per layout seat in a single transaction
  (`src/server/shows/`).
- Seed: 3 venues (uneven rows + aisles), 4 shows incl. one **deliberately sold out** with a 3-person
  Premium waitlist, 1 admin / 2 organisers / 8 customers.

**Check** — ✅ In psql, inserting a second live claim for a seat is rejected by
`ShowSeat_showId_seatId_key`. Sold-out show reads 28/28 BOOKED; 3 WAITING.

**Broke / notes**
- None. `package.json#prisma` seed config prints a Prisma 7 deprecation warning (harmless on 6.x).
