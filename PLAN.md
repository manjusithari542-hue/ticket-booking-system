# PLAN.md — build order

Work top to bottom. Do not start a phase until the previous phase's check passes.
After each phase: commit, and append to `PROGRESS.md` what changed and what broke.

---

## Phase 0 — Foundations
- [ ] Next.js 15 + TypeScript + Tailwind, strict mode, path aliases.
- [ ] Postgres connected; Prisma initialised; separate test database wired to Vitest.
- [ ] Auth.js credentials + bcrypt + role in JWT; `requireRole()` server helper.
- [ ] Error envelope, Zod boundary validation, correlation-ID logging.
- [ ] `lock_timeout` and `statement_timeout` set on the connection.
- **Check:** log in as each role; wrong-role route returns 403.

## Phase 1 — Schema and seed (before any UI)
- [ ] `Venue`, `SeatLayout`, `Seat`, `SeatCategory`, `Show`, `ShowSeat`, `Booking`,
      `BookingSeat`, `WaitlistEntry`, `OutboxEvent`, `AuditLog`. Money as `Int` minor units.
- [ ] Raw SQL migration for the partial unique index on live seat claims.
- [ ] Show creation materialises `ShowSeat` rows from the layout, in one transaction.
- [ ] Seed: 2 venues (one with aisles and uneven rows), 4 shows, one **deliberately sold out**
      so the waitlist demos with no setup, 8 customers, 2 organisers, 1 admin.
- [ ] Mermaid ER diagram committed.
- **Check:** in psql, try to give one `ShowSeat` two live claims — the database rejects it.

## Phase 2 — Holds, TTL, concurrency (the highest-graded work)
- [ ] `POST /api/holds` — sorted seat IDs, `FOR UPDATE` on the whole set, all-or-nothing,
      `holdToken` + `heldUntil` returned with the configured TTL.
- [ ] Availability queries treat `heldUntil > now()` as the definition of held.
- [ ] `DELETE /api/holds/:token` — explicit release.
- [ ] Reaper job (30s) that normalises expired rows and emits change events only.
- [ ] `Idempotency-Key` on holds.
- [ ] `scripts/concurrency/single-seat.ts`, `multi-seat.ts`, `ttl-race.ts`.
- **Check:** all three scripts green; output saved to `docs/proof/`. Then stop the reaper and
      confirm expired seats are still bookable by someone else — that proves the semantics.

## Phase 3 — Booking, cancellation, outbox, QR
- [ ] `POST /api/bookings` — converts a hold by token inside a transaction, idempotent.
- [ ] `POST /api/bookings/:id/cancel` — releases seats, triggers the waitlist cascade.
- [ ] `OutboxEvent` written in the same transaction as the booking; worker with
      `SKIP LOCKED`, exponential backoff, dead letter after 5, admin retry view.
- [ ] QR generated from a signed reference; email with inline `cid:` attachment.
- [ ] `GET /api/tickets/verify/:token` — validates, marks scanned, rejects reuse.
- **Check:** point the email key at a dead host — booking still succeeds, the event retries
      with growing delays, then dead-letters visibly. Tampered QR fails verification.

## Phase 4 — Waitlist and the offer cascade
- [ ] `POST /api/waitlist` — FIFO per (show, category), unique per user, sold-out only.
- [ ] Cancellation claims the queue head with `FOR UPDATE SKIP LOCKED` and reserves the seat
      against that entry with `offerExpiresAt` + `offerToken`.
- [ ] `POST /api/offers/:token/accept` — validates the token *inside* the claiming transaction.
- [ ] Expiry cascade, idempotent, walks to the next entry; empty queue returns the seat to
      general availability.
- [ ] All six edge cases from CLAUDE.md §3 handled and tested.
- [ ] `scripts/waitlist-cascade.ts`.
- **Check:** 5 waitlisted users, 1 cancellation, first offer expires — the offer walks the queue
      in order and the seat is never double-sold.

## Phase 5 — Real-time
- [ ] `GET /api/shows/:id/stream` — SSE, versioned diffs, 20s heartbeat.
- [ ] Emit on hold, release, expiry, booking, cancellation, offer.
- [ ] Client: reconnect with backoff, full refetch when the version gap is too large, polling
      fallback after 3 failures.
- **Check:** two browsers on one show; a hold in one appears in the other within a second.
      Kill the connection and confirm it self-heals without a page refresh.

## Phase 6 — Frontend
- [ ] `DESIGN.md` written and self-critiqued **before** any component work (CLAUDE.md §7).
- [ ] Browse and filter events; event detail.
- [ ] **The seat map** — architectural fidelity, states by shape and fill and label, zoom/pan,
      keyboard navigation, screen-reader announcements, countdown ring on the selection.
- [ ] Checkout with the persistent hold countdown and a designed expiry path.
- [ ] Confirmation as a real ticket stub with perforation and the QR on the tear-off.
- [ ] Booking history and cancellation; waitlist join and offer-acceptance screens.
- [ ] Organiser: create show, booking summary, revenue per event.
- [ ] Admin: venues, seat layouts, categories, outbox health.
- [ ] Every state designed: loading, empty, error, hold-expired, seats-taken, offer-expired,
      sold-out-with-waitlist.
- **Check:** Lighthouse accessibility ≥ 95; complete a booking with keyboard only; 375px works.

## Phase 7 — Deploy and document
- [ ] Deploy to Render or Railway with hosted Postgres; scheduler running; SSE verified in prod.
- [ ] Seed production demo data including the sold-out show; demo-reset endpoint.
- [ ] README with setup, `.env.example`, API docs, ER diagram, demo logins, seat-hold and
      waitlist explanation, screenshots, and the proof output.
- [ ] `DESIGN-WRITEUP.md` — 800 words max, structure per CLAUDE.md §8.4. Count the words.
- [ ] `EXPLAIN.md` — the plain-language walkthrough for the candidate.
- **Check:** clone into a fresh directory and follow your own README literally. Anything needing
      a step you didn't write down is a README bug.

---

## Reuse
The outbox worker, email interface, error envelope, `requireRole()` helper, and the deploy and
seeding setup are the same shapes as the healthcare project. Port them rather than rewriting —
but re-read them first, because they are being adapted, not copy-pasted.

## If time runs short
Cut in this order — never the reverse:
1. Organiser revenue reporting (keep booking summary)
2. Zoom/pan on the seat map (keep keyboard navigation)
3. Admin venue editor (seed layouts instead)

Never cut: the concurrency proofs, the TTL semantics, the waitlist cascade, the QR signature,
or the write-up.
