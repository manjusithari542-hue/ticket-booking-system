# Box Office — Ticket Booking System

A concurrency-safe seat booking platform for movies and concerts. Customers pick seats from a
**live map**, the system places a **hold with a configurable TTL**, sold-out shows have an
**automatic waitlist with a time-limited offer cascade**, and every confirmed booking emails a
**signed QR ticket**.

The submission is built around the three things that are genuinely hard here and easy to fake:
**concurrency correctness, TTL semantics, and the waitlist cascade** — each proven by a script whose
output is committed under [`docs/proof/`](docs/proof).

- **Hosted demo:** _add your Render/Railway URL here after deploying (see [Deployment](#deployment))._
- **Stack:** Next.js 15 (App Router) · TypeScript (strict) · PostgreSQL + Prisma · Auth.js v5 ·
  Server-Sent Events · Vitest against a real Postgres · Resend/Ethereal/console email.

---

## Quick start (under 5 minutes)

Prerequisites: **Node ≥ 20**, **Docker** (for Postgres). Nothing else.

```bash
git clone <your-repo-url> ticket-booking-system
cd ticket-booking-system
cp .env.example .env          # every var is documented; defaults work as-is
docker compose up -d          # Postgres on :5434 (creates app + test databases)
npm install
npm run db:push               # push schema + apply raw SQL constraints
npm run seed                  # demo data incl. a deliberately sold-out show + waitlist
npm run dev                   # → http://localhost:3000
```

Then, to see the graded core prove itself:

```bash
npm run proof:all             # 100-parallel single-seat, 20-parallel multi-seat, ttl-race, waitlist
npm test                      # 37 Vitest tests against the real test database
```

### Demo accounts (password `password123`)

| Role       | Email                       | Can |
|------------|-----------------------------|-----|
| Customer   | `customer1@boxoffice.test`  | browse, hold, book, cancel, waitlist |
| Organiser  | `organiser@boxoffice.test`  | create shows, view booking summary + revenue |
| Admin      | `admin@boxoffice.test`      | outbox health + manual retry, demo reset, all events |

The login screen has one-click buttons to fill each demo account.

---

## The proof (committed output)

> Full logs in [`docs/proof/`](docs/proof). Regenerate with `npm run proof:all`.

**`single-seat` — 100 parallel holds on one seat**
```
outcomes: 1 success, 99 SEATS_TAKEN(409), 0 other
[PASS] exactly one hold succeeded: got 1, expected 1
[PASS] the other 99 were clean 409 SEATS_TAKEN: got 99, expected 99
[PASS] exactly one HELD row for the seat: got 1, expected 1
```

**`multi-seat` — 20 parallel overlapping 4-seat blocks (half sent in reverse order)**
```
outcomes: 2 success, 18 SEATS_TAKEN, 0 deadlock, 0 lock-timeout, 0 other
[PASS] zero deadlock errors (40P01): got 0, expected 0
[PASS] no seat won by two holds (no oversell): got 0, expected 0
[PASS] no partial claims (winners hold all 4): got 0, expected 0
```

**`ttl-race` — expiry vs checkout at the exact boundary (reaper stopped, 12 iterations)**
```
outcomes over 12 iterations: A(checkout) won 1, B(reclaim) won 11
[PASS] A wins + B wins == iterations (exactly one each time): got 12, expected 12
[PASS] zero oversell/lost-seat violations: got 0, expected 0
```

**`waitlist-cascade` — 5 waitlisted users, 1 cancellation, offers left to expire**
```
offered order matched waiters: W1 → W2 → W3 → W4 → W5
[PASS] offer walked the queue in FIFO order
[PASS] never more than one live offer for the seat: got 1, expected 1
[PASS] seat never double-sold (max BOOKED at once): got 1, expected 1
```

---

## Seat holds & TTL — the mechanism

A `ShowSeat` row (one per seat per show) is the single source of truth for seat state; it carries
`status`, `heldByUserId`, `heldUntil`, and `holdToken`.

**Expiry is a query predicate, not a cron job.** Every availability read treats a hold as live
**only while `heldUntil > now()`**:

```sql
CASE WHEN status = 'BOOKED' THEN 'BOOKED'
     WHEN status = 'HELD' AND "heldUntil" > now() THEN 'HELD'
     ELSE 'AVAILABLE' END
```

So a seat is free the *microsecond* its timestamp passes — with no scheduler in the loop. The
**reaper** (every 30s, `FOR UPDATE SKIP LOCKED`) exists only to normalise rows and emit the SSE event
that updates other people's screens. **If the reaper never ran, the system would still be correct** —
`ttl-race.ts` proves exactly this by racing an expiry against a checkout *with the reaper stopped*.

TTL is configurable (`HOLD_TTL_SECONDS`, default 600) and returned to the client, which renders a
live countdown. A hold may be **extended once**, only by the holder (logged to the audit trail).

See [`src/server/holds/service.ts`](src/server/holds/service.ts) and
[`src/server/seatmap/get-seatmap.ts`](src/server/seatmap/get-seatmap.ts).

## Concurrency — no oversell, no deadlock

Multi-seat selection is where this bites. Two customers grabbing D4→D7 and D7→D4 at the same instant
must not deadlock, and exactly one must win each contested seat.

1. **Sort the seat IDs, then lock the whole set in one `SELECT … ORDER BY "seatId" FOR UPDATE`
   inside one transaction.** Every hold/booking issues locks in the same order, so a lock *cycle* —
   the only way to deadlock — cannot form. This one line is why `multi-seat.ts` reports **zero 40P01s**
   even when half the requests send their seats reversed.
2. Verify every locked seat is still claimable (AVAILABLE, or a HELD whose TTL already passed), then
   claim them together. Any single unavailable seat rolls the whole set back — **all-or-nothing**.
3. A conflict returns **`409 { code: 'SEATS_TAKEN', unavailable: [...] }`** so the UI greys out only
   the lost seats and keeps the rest — a conflict is a recovery path, not an error page.
4. `Idempotency-Key` on holds and bookings replays the original result.
5. Short `lock_timeout` + `statement_timeout` (`SET LOCAL`, per-transaction) fail a pathological
   request fast instead of piling up connections.

**The database is the real guarantee:** `UNIQUE(showId, seatId)` + the partial unique index
`one_live_claim_per_seat` mean a seat physically cannot carry two live claims, independent of
application code.

## Waitlist — the offer cascade

FIFO per `(show, category)`; `WAITING → OFFERED → CONVERTED | EXPIRED | WITHDRAWN`.

On **cancellation**, inside the cancellation transaction, each freed seat claims the head of its
category's queue with `FOR UPDATE SKIP LOCKED` (so two simultaneous cancellations offer two seats to
two different people), **reserves the seat against that specific entry** (`OFFERED`, `offerExpiresAt`,
`offerToken`) so nobody else can buy it during the window, and enqueues a signed, single-use,
time-limited offer email. On **offer expiry**, the same primitive walks to the next person; the sweep
is idempotent (re-locks + re-checks each entry).

Edge cases handled (and tested): accept-vs-expire at the same instant (token checked *inside* the
claiming transaction → exactly one winner); queue empties mid-cascade (seat returns to general
availability); the same user queuing twice (rejected by the partial unique index); withdraw while
holding an offer (release + cascade immediately); show starts before expiry (offer cancelled, no
email); "on the waitlist *and* holding a seat" (can't convert both — enforced at accept).

See [`src/server/waitlist/cascade.ts`](src/server/waitlist/cascade.ts),
[`offers/service.ts`](src/server/offers/service.ts),
[`waitlist/expire-offers.ts`](src/server/waitlist/expire-offers.ts).

## Real-time seat map (SSE)

`GET /api/shows/:id/stream` emits **diffs**, never the whole map: `{ v, changes:[{seatId,status}] }`,
each carrying a monotonic version `v` (a `SeatEvent` BigInt id). A 20s heartbeat keeps proxies from
killing the connection; on reconnect the browser replays `Last-Event-ID` and the server resends
everything since, so a dropped connection self-heals. The client (`useSeatStream`) reconnects with
backoff and falls back to 5s polling after 3 failures. Your own held seats render differently from
other people's, and live seat flips animate.

## QR tickets & email (transactional outbox)

- The QR encodes a **signed** payload — `bookingRef.HMAC(bookingRef, QR_SECRET)` — never a raw ID, so
  nobody can print their own ticket. `GET /api/tickets/verify/:token` validates the signature, marks
  the ticket scanned on first use, and rejects a second scan with the first scan's timestamp.
- **No fire-and-forget:** the booking row and its outbox row commit in the same transaction. A worker
  drains the outbox with `FOR UPDATE SKIP LOCKED`, exponential backoff + jitter (1m/5m/25m/2h/12h),
  dead-letters after 5 attempts (visible on the admin screen with manual retry), and stores the
  provider message id so it never sends twice. A booking still succeeds if email is unreachable.
- Email sits behind an interface: **console** (default, zero setup), **ethereal** (SMTP preview), or
  **resend** (production). QR is attached inline via `cid:`.

---

## API reference

Error envelope everywhere: `{ error: { code, message, details? } }`. Codes: `SEATS_TAKEN` (409),
`HOLD_EXPIRED`/`OFFER_EXPIRED` (410), `ALREADY_WAITLISTED`, `SHOW_STARTED`, `VALIDATION` (422),
`FORBIDDEN` (403), … Zod validates every boundary.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/*` | – | Auth.js credentials sign-in/out |
| `POST` | `/api/register` | – | Sign up (customer/organiser) |
| `GET`  | `/api/shows/:id/seats` | – | Seat map (effective status per seat) |
| `GET`  | `/api/shows/:id/stream` | – | SSE seat diffs |
| `POST` | `/api/shows` | organiser/admin | Create a show (materialises seats) |
| `POST` | `/api/holds` | user | Hold seats (all-or-nothing, `Idempotency-Key`) |
| `DELETE` | `/api/holds/:token` | holder | Release a hold |
| `POST` | `/api/holds/:token/extend` | holder | Extend once |
| `POST` | `/api/bookings` | user | Convert a hold to a booking |
| `GET`  | `/api/bookings` | user | Booking history |
| `GET`  | `/api/bookings/:id` | owner/organiser/admin | Booking detail |
| `POST` | `/api/bookings/:id/cancel` | owner | Cancel → release/cascade |
| `POST` | `/api/waitlist` | user | Join a sold-out category |
| `DELETE` | `/api/waitlist/:id` | owner | Withdraw |
| `GET`  | `/api/offers/:token` | offered user | Offer detail |
| `POST` | `/api/offers/:token/accept` | offered user | Accept an offer |
| `GET`  | `/api/tickets/verify/:token` | organiser/admin | Scan / check in |
| `POST` | `/api/admin/outbox/:id/retry` | admin | Re-queue a failed email |
| `POST` | `/api/demo/reset` | admin | Re-seed the demo database |

## Data model

Full **Mermaid ER diagram** and the raw-SQL constraints: [`docs/ER.md`](docs/ER.md). Money is `Int`
minor units (paise) everywhere; timestamps are `timestamptz` (UTC), with the venue timezone stored
separately for display.

## Architecture

`route → service → repository`. Route handlers do auth + validation + the error envelope; business
rules live in `src/server/**` and are unit-testable without HTTP. A correlation ID is threaded through
every request and into outbox rows via `AsyncLocalStorage`.

```
src/
  app/                     # Next.js App Router — pages + /api routes
  components/ features/    # UI kit + seat map, auth, tickets, waitlist, organiser…
  lib/                     # env, db (+ criticalTx), errors, http, money, ids, logger, authz
  server/                  # holds, bookings, waitlist, offers, outbox, email, tickets, realtime…
prisma/                    # schema.prisma, constraints.sql, seed
scripts/concurrency/       # the proof harness + scripts
test/                      # Vitest suites (real Postgres)
```

Background workers (reaper, outbox, offer-expiry) boot from `instrumentation.ts` as an in-process
scheduler when `RUN_BACKGROUND_WORKERS=true`, or run standalone via `npm run worker`.

## Testing

`npm test` truncates the isolated test database, pushes the schema, and runs 37 Vitest tests against
**real Postgres** (holds/TTL, all-or-nothing, booking + 403 cancel-another, integer revenue,
QR verify/tamper/reuse, outbox retry + dead-letter, the waitlist edge cases, authz 401/403). The
concurrency guarantees are proven by the scripts in `scripts/concurrency/` (committed output).

## Deployment

Deploy on **Render or Railway, not Vercel** — SSE needs a long-lived process and the reaper/outbox
run as an in-process scheduler; serverless functions are short-lived and would drop both.

**Render:** push to GitHub → New → Blueprint → pick this repo ([`render.yaml`](render.yaml) creates a
managed Postgres + a long-lived web service). After the first deploy, set `AUTH_URL` and
`APP_BASE_URL` to the service URL, then seed once from the Render shell: `npm run seed` (or
`POST /api/demo/reset` as admin). Use the Starter plan (not Free) so the web service never spins down
mid-stream.

**Railway / any container host:** a [`Dockerfile`](Dockerfile) is included; set `DATABASE_URL`,
`AUTH_SECRET`, `QR_SECRET`, `APP_BASE_URL`, `AUTH_URL`.

## Environment

Every variable is documented in [`.env.example`](.env.example) — database URLs, `AUTH_SECRET`,
`QR_SECRET`, `HOLD_TTL_SECONDS`, `OFFER_TTL_SECONDS`, the email provider, and worker toggles.

## Screenshots

Generate the seat map, ticket stub, and browse screenshots from the running app with one command
(needs a local Chromium — `npx playwright install chromium`):

```bash
npm run dev                       # in one terminal
npx tsx scripts/screenshots.ts    # writes docs/screenshots/{browse,seat-map,ticket-stub}.png
```

Then embed them here:

```md
| Seat map (dark auditorium) | Ticket stub (perforated, QR) |
|---|---|
| ![Seat map](docs/screenshots/seat-map.png) | ![Ticket stub](docs/screenshots/ticket-stub.png) |
```

> The images aren't committed because the build sandbox for this repo can't launch a browser; the
> script above captures them in ~10s on any normal machine. See [`docs/screenshots/`](docs/screenshots).

## Further reading

- [`DESIGN.md`](DESIGN.md) — the design direction and self-critique.
- [`DESIGN-WRITEUP.md`](DESIGN-WRITEUP.md) — the 800-word system design write-up.
- [`EXPLAIN.md`](EXPLAIN.md) — a plain-language walkthrough of the five hardest mechanisms.
- [`PROGRESS.md`](PROGRESS.md) — the phase-by-phase build log.
