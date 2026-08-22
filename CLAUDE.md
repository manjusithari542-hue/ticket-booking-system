# CLAUDE.md — Ticket Booking System

## What this is
A graded take-home. Assume most candidates ship a working seat-picker that books tickets on
the happy path and falls apart the moment two people click the same seat. The submission wins
on **concurrency correctness, TTL semantics, and the waitlist offer cascade** — the three
things that are genuinely hard here and that almost everyone fakes.

## The grader's rubric (from the brief, in their priority order)
1. Seat hold TTL and auto-release mechanism
2. Concurrency protection for simultaneous seat selection
3. Waitlist auto-assignment and time-limited offer flow
4. Seat map data model and real-time status updates
5. QR code generation and email delivery
6. API design, code structure, and documentation

**Build in that order.** If time runs out, ship fewer features at production standard rather
than every feature at demo standard.

## Hard rules
1. **Nothing is done until it is proven.** Every concurrency and TTL claim needs a script that
   demonstrates it, with committed output. Assertions in a README are worthless.
2. **Overselling is the only unforgivable bug.** One seat, one buyer, under any interleaving.
   The database enforces this, not application code.
3. **Money is integers in minor units** (paise/cents). Never a float, never a JS `number` for
   currency arithmetic. A revenue report that is off by a rounding error fails the brief.
4. **No fire-and-forget side effects.** Emails go through a transactional outbox, never inline
   in a request handler.
5. **A QR code is a bearer token.** Encode a signed reference, not a raw database ID, or
   anyone can print their own ticket. This is a security decision and it gets graded as one.
6. **Time is UTC everywhere** (`timestamptz`), with the venue timezone stored separately.
7. **Server-side authorization on every route.** A customer hitting an organiser endpoint gets
   403, and there is a test asserting it.
8. **Small, readable commits.** The grader reads the git log.

## Stack (fixed)
- **Next.js 15 (App Router) + TypeScript** — one repo, one deploy.
- **PostgreSQL** + **Prisma**. Non-negotiable: the no-oversell guarantee is a unique constraint,
  a transaction, and row locks. SQLite cannot demonstrate any of it.
- **Deploy on Render or Railway, not Vercel.** You need a long-lived process for SSE and a
  reliable in-process scheduler. Say why in the write-up — choosing a host for a technical
  reason is a judgment signal.
- **Auth**: Auth.js credentials + bcrypt, role in the JWT.
- **Email**: Resend (free tier) behind an interface; Ethereal locally.
- **QR**: `qrcode` npm, generated server-side as a PNG buffer, attached to the email inline.
- **Real-time**: Server-Sent Events. One endpoint per show. Polling fallback if the connection
  drops. Do not reach for WebSockets — you need one-way push and SSE reconnects for free.
- **Testing**: Vitest against a real Postgres test database. Not mocks for the concurrency work.

---

## §1 Seat holds and TTL — get the semantics right

Most submissions run a cron every minute that flips expired holds back to available. That is
wrong, and the bug is visible: for up to 60 seconds a seat nobody holds still shows as taken.

**The TTL must be effective the instant it passes, independent of any scheduler.**

- A `ShowSeat` row carries `status`, `heldByUserId`, `heldUntil`, `holdToken`.
- **Every availability query treats a hold as live only while `heldUntil > now()`.** Expiry is
  therefore a property of the data, not an event that has to fire. The seat is free the
  microsecond the timestamp passes.
- The reaper (every 30s) exists only to normalise rows and emit the SSE event that updates
  other people's screens. If the reaper never ran, the system would still be *correct* — just
  less responsive. **Say exactly this in the write-up.** It is the single sharpest observation
  available in this brief.
- Hold TTL is configurable (`HOLD_TTL_SECONDS`, default 600) and returned to the client, which
  renders a live countdown. Never hardcode 10 minutes in three places.
- Extending a hold is allowed once, and only by the holder. Log it.

**Partial unique index** — the real guarantee:
```sql
CREATE UNIQUE INDEX one_live_claim_per_seat ON "ShowSeat" (id)
  WHERE status IN ('HELD','BOOKED');
```
plus a `UNIQUE (showId, seatId)` on the row itself. Design the table so that a seat physically
cannot carry two live claims.

---

## §2 Concurrency — and the part everyone misses

Single-seat locking is easy. **Multi-seat selection is where this brief actually bites**, and
it is the difference between a good submission and a great one.

A customer picks seats D4, D5, D6, D7 and it must be **all-or-nothing**. Two customers picking
overlapping ranges at the same instant must not deadlock, and exactly one must win each
contested seat.

Requirements:
1. **Sort the seat IDs before locking.** Always acquire locks in the same deterministic order
   (ascending seat ID). Two transactions grabbing D4→D7 and D7→D4 simultaneously will deadlock;
   sorting eliminates the cycle entirely. This one line is the most senior thing in the whole
   project — explain it in the write-up.
2. `SELECT ... FOR UPDATE` on the whole sorted set inside one transaction, verify every seat is
   still free, then claim them together. Any single unavailable seat rolls back all of them.
3. On conflict return `409` with `{ code: 'SEATS_TAKEN', unavailable: ['D5'] }` so the UI can
   grey out exactly the lost seats and keep the rest of the selection. **A conflict is a
   recovery path, not an error page.**
4. `Idempotency-Key` on hold and on booking; a replayed request returns the original result.
5. Set a short `lock_timeout` and `statement_timeout` so a pathological request fails fast
   instead of piling up connections.

**Required proof — `scripts/concurrency/`:**
- `single-seat.ts` — 100 parallel holds on one seat. Assert 1 success, 99 clean 409s, 1 row.
- `multi-seat.ts` — 20 parallel requests for overlapping 4-seat blocks. Assert no oversell, no
  partial claims, and **zero deadlock errors** (`40P01`).
- `ttl-race.ts` — user A's hold expires at the exact moment user B claims it and A checks out.
  Assert exactly one of them ends up with the seat.
Commit the output under `docs/proof/`.

---

## §3 Waitlist — the offer cascade

This is the most intricate flow in the brief and the one most likely to be hand-waved.

**Model:** `WaitlistEntry(showId, categoryId, userId, position, status, createdAt)`, FIFO per
`(show, category)`. Statuses: `WAITING → OFFERED → CONVERTED | EXPIRED | WITHDRAWN`.

**On cancellation:**
1. Release the seat inside the cancellation transaction.
2. Claim the head of the queue with `FOR UPDATE SKIP LOCKED` — safe if two cancellations land
   simultaneously, and it correctly offers two different seats to two different people.
3. Reserve the seat *against that specific entry* (`status = OFFERED`, `offerExpiresAt`,
   `offerToken`) so nobody else can buy it during the offer window. **An offer that doesn't
   hold the seat is not an offer.**
4. Enqueue the email with a signed, single-use, time-limited link.

**On offer expiry:** cascade to the next entry — same transaction shape, and it must be
idempotent. Running the cascade twice must not skip a person or double-offer a seat.

**The edge cases that separate submissions.** Handle each, and list them in the write-up:
- The offer expires in the same millisecond the user submits → the token check happens *inside*
  the claiming transaction, so exactly one outcome wins.
- The queue empties mid-cascade → the seat returns to general availability and the seat map
  updates.
- A user is on the waitlist and also holds a seat → allowed, but they cannot convert both;
  decide the rule and enforce it in one place.
- The same user sits in the queue twice → rejected by `UNIQUE (showId, categoryId, userId)`.
- A user withdraws while holding an active offer → release the seat, cascade immediately.
- The show starts before the offer expires → cancel the offer, release the seat, no email.

**Required proof:** `scripts/waitlist-cascade.ts` — 5 waitlisted users, 1 cancellation, first
offer left to expire, assert the offer walks the queue in order and the seat is never
double-sold.

---

## §4 Seat map and real-time status

**Data model.** A `Venue` owns a `SeatLayout` (the template: sections, rows, seat numbers,
category, and `x`/`y` grid coordinates). Creating a `Show` materialises one `ShowSeat` row per
seat. Yes, that is a row per seat per show — it is the right call, because status, price, and
hold state are per-show. Say so explicitly in the write-up and name the alternative you
rejected (computing status from a bookings table, which cannot be locked per seat).

Layout must handle real venues: uneven rows, aisles as gaps, and seats that are not a
rectangle. A grid that assumes 10×10 is a toy.

**Real-time.** `GET /api/shows/:id/stream` (SSE):
- Emits **diffs**, never the whole map: `{ v: 47, changes: [{ seatId, status }] }`.
- Every payload carries a monotonic version. If the client's version falls behind, it refetches
  the full map once — this is what makes a dropped connection self-heal.
- Heartbeat comment every 20s so proxies don't kill the connection.
- Client reconnects with backoff and falls back to 5s polling after 3 failures.
- Emit on: hold, release, expiry, booking, cancellation, waitlist offer.

The customer's own held seats render differently from other people's held seats. Everyone
forgets this and it makes the map instantly confusing.

---

## §5 QR tickets and email

- QR encodes a **signed** payload: `bookingRef.HMAC(bookingRef, secret)` — or a short JWT with
  `exp` at showtime. Never a bare ID.
- `GET /api/tickets/verify/:token` validates the signature, returns booking details, and marks
  the ticket `SCANNED` on first use. A second scan returns `ALREADY_USED` with the first scan's
  timestamp. Build the scan screen too; it takes an hour and it is the kind of thing a grader
  remembers.
- QR embedded in the email as an inline attachment (`cid:`), because half of all clients block
  remote images.
- Email is HTML with a plain-text alternative, table-based layout, inline CSS, under 102KB.
- Outbox pattern: booking row and outbox row committed in the same transaction; worker drains
  with `FOR UPDATE SKIP LOCKED`, exponential backoff with jitter (1m, 5m, 25m, 2h, 12h), dead
  letter after 5 attempts, surfaced on an admin screen with manual retry.
- Idempotent dispatch — store the provider message ID, never send twice.

---

## §6 API and code structure

- REST, plural nouns: `/api/shows/:id/seats`, `/api/holds`, `/api/bookings`,
  `/api/bookings/:id/cancel`, `/api/waitlist`, `/api/offers/:token/accept`.
- One error envelope: `{ error: { code, message, details? } }` with stable codes —
  `SEATS_TAKEN`, `HOLD_EXPIRED`, `OFFER_EXPIRED`, `ALREADY_WAITLISTED`, `SHOW_STARTED`.
- Zod at every boundary. Correct status codes: 409 for conflicts, 410 for expired holds and
  offers, 422 for validation.
- Rate-limit hold creation per user per show — otherwise one script can park an entire venue.
- `route → service → repository`. No Prisma calls in route handlers. Business rules unit-
  testable without HTTP.
- Structured logging with a correlation ID threaded into outbox rows, so one booking is
  traceable end to end.

---

## §7 Frontend — design direction

**Do not build the default AI aesthetic.** Forbidden: near-black plus one acid accent;
violet/indigo (`#6366F1` and neighbours); glassmorphism; gradient-filled headlines; floating
blurred orbs; scroll-triggered fade-ups everywhere; emoji as iconography; "✨" anything.

**The vernacular here is the box office**: seat charts, row letters, ticket stock, perforation,
stamped ink, marquee lettering, stub tear-offs. Draw on that, not on generic SaaS.

**Two registers.** Browsing and account pages sit on a light, editorial chrome — event
photography, strong typographic hierarchy, generous space. **The seat map itself sits on a dark
auditorium surface**, because you are looking into a darkened house and the screen or stage is
the light source. That is a *reasoned* use of dark, not a default, and the contrast between the
two surfaces is most of the perceived quality.

**Process — follow it, do not skip to code.** Write `DESIGN.md` first: 5–6 named hex tokens,
a display face, a body face, a mono face for seat labels and prices, a type scale, spacing
scale, and one signature element, each justified against *this* brief. Then critique it: would
this same plan fall out of any generic "ticket app" prompt? Where it would, change it.

**Signature element — the seat map.** This is the product; spend real time on it:
- Draw the house with architectural fidelity: a curved screen or stage marker, aisles as real
  gaps, row letters in the margins, section labels, and the sightline implied by the curve.
- Seat states are distinguished by **shape and fill and label**, never colour alone: available
  (outline), your selection (filled, ring), held by someone else (hatched), booked (solid,
  dimmed), your booking (marked with your initials).
- Hover shows category and price in a small tooltip anchored to the seat.
- Zoom and pan on large venues; pinch on mobile; keyboard arrows move seat to seat and the
  focused seat is announced by screen readers as "Row D, seat 7, Premium, ₹450, available."
- The hold countdown lives **on the map**, as a ring around the selection, plus a persistent
  bar. Under 60 seconds it changes label as well as colour.
- When someone else takes a seat you were looking at, it flips with a small, legible animation.
  Real-time only feels real if you can see it happen.

**Ticket stub.** The confirmation screen renders an actual stub: perforated edge (a repeating
radial-gradient mask, not an image), the QR on the tear-off, monospace booking reference,
seat and showtime set large. This is the screenshot that ends up in the README.

**Quality floor:** WCAG AA (verify contrast on the dark map surface); full keyboard path
through selection and checkout; 375px works and the map scrolls with snap; every state
designed — loading (skeleton map), empty (no shows), error, hold-expired, seats-taken,
offer-expired, sold-out-with-waitlist; `prefers-reduced-motion` honoured.

**Motion budget:** springs (`stiffness: 380, damping: 32`), nothing over 400ms, only `transform`
and `opacity`. Animate: seat selection, the countdown ring, live seat flips from SSE, the
409 rollback (a single lateral shake on the lost seats), and the stub sliding into place. Nothing
else moves.

---

## §8 Deliverables
1. **Source zip** — clean tree, no `node_modules`, no `.env`, no dead code.
2. **README** — setup in under 5 minutes, `.env.example` fully documented, API docs, Mermaid ER
   diagram, seeded demo accounts for all three roles, and a dedicated section explaining the
   seat-hold and waitlist logic (the brief asks for this by name). Embed the seat map and stub
   screenshots and the concurrency proof output.
3. **Hosted URL** — deployed, seeded with a sold-out show so the waitlist is demonstrable
   without setup, plus a demo-reset endpoint.
4. **System design write-up, 800 words max** — in this order: seat hold and TTL mechanism (lead
   with "expiry is a query predicate, not a cron job"), concurrency prevention (deterministic
   lock ordering for multi-seat, and why the DB constraint is the real guarantee), waitlist
   auto-assignment, time-limited offer handling and its race conditions, then one short section
   naming your own tradeoffs and what you would do differently with more time. Cite the proof
   scripts.
5. **`EXPLAIN.md`** *(not requested by the brief — write it anyway, for the candidate, not the
   grader)*: a plain-language walkthrough of the five hardest mechanisms — the lock ordering,
   the TTL predicate, the outbox, the offer cascade, the QR signature — each with the file and
   line where it lives, what breaks without it, and the follow-up question an interviewer would
   ask. Anything shipped has to be defensible in a room.

---

## §9 Definition of done
- [ ] 100 parallel holds on one seat: 1 success, 99 clean 409s, 1 row.
- [ ] 20 parallel overlapping 4-seat requests: no oversell, no partial claims, zero deadlocks.
- [ ] A hold is treated as expired the instant `heldUntil` passes, with the reaper stopped.
- [ ] Booking succeeds end-to-end with the email provider unreachable (retries, then visible
      dead letter).
- [ ] Cancel → offer → let it expire → next in line offered, in order, seat never double-sold.
- [ ] QR verifies once; a second scan is rejected with the first scan's timestamp.
- [ ] Tampering with a QR payload fails signature verification.
- [ ] Two browsers open on one show: a hold in one appears in the other within a second.
- [ ] Organiser revenue figures reconcile exactly against booking rows, in integer minor units.
- [ ] A customer cannot cancel another customer's booking (test asserts 403).
- [ ] Lighthouse accessibility ≥ 95 on browse, seat map, and confirmation.
- [ ] `git clone && cp .env.example .env && npm i && npm run db:push && npm run seed && npm run dev`
      works on a clean machine.
- [ ] Write-up under 800 words, every claim backed by something in the repo.
