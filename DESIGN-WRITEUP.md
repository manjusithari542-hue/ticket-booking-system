# System design write-up

## Seat hold & TTL

**Expiry is a query predicate, not a cron job.** A `ShowSeat` row (one per seat per show) holds
`status`, `heldByUserId`, `heldUntil`, `holdToken`. Every availability read treats a hold as live
only while `heldUntil > now()`; a stale `HELD` row reads `AVAILABLE` the microsecond its timestamp
passes. Nothing has to fire for expiry to take effect. The reaper (every 30s, `FOR UPDATE SKIP
LOCKED`) only normalises rows and emits the SSE event that refreshes other screens — if it never ran,
the system would still be *correct*, just less visually responsive. `ttl-race.ts` proves this by
racing an expiry against a checkout **with the reaper stopped**: across every iteration exactly one
of the two ends up with the seat. TTL is configurable (`HOLD_TTL_SECONDS`) and returned to the
client for the countdown; a hold may be extended once, by the holder only.

## Concurrency prevention

Single-seat locking is easy; multi-seat is where correctness is won. Two moves:

1. **Deterministic lock ordering.** A hold sorts its seat IDs ascending, then locks the whole set in
   one `SELECT … ORDER BY "seatId" FOR UPDATE`. Because every hold and booking acquires locks in the
   same order, a lock *cycle* — the only way two transactions deadlock — cannot form. `multi-seat.ts`
   fires 20 overlapping 4-seat requests, half with their seats reversed, and reports **zero `40P01`
   deadlocks** and zero oversell.
2. **All-or-nothing claim.** Inside the transaction we verify each locked seat is still claimable
   (AVAILABLE, or a HELD past its TTL) and claim them together; one unavailable seat rolls the whole
   set back and returns `409 { code:'SEATS_TAKEN', unavailable:[…] }`, so the UI greys out only the
   lost seats.

**The database is the real guarantee**, not application code: `UNIQUE(showId, seatId)` plus the
partial unique index `one_live_claim_per_seat` make it physically impossible for a seat to carry two
live claims. `single-seat.ts` (100 parallel holds on one seat → 1 success, 99 clean 409s, 1 row)
demonstrates it. A short per-transaction `lock_timeout`/`statement_timeout` (`SET LOCAL`, so
long-lived SSE work is unaffected) fails pathological requests fast. `Idempotency-Key` replays the
original result of a hold or booking.

## Waitlist auto-assignment

FIFO per `(show, category)`: `WAITING → OFFERED → CONVERTED | EXPIRED | WITHDRAWN`. One primitive,
`offerSeatToWaitlistHead`, is shared by cancellation and offer-expiry so "walk to the next person" is
defined once. It claims the queue head with `FOR UPDATE SKIP LOCKED` — so two simultaneous
cancellations correctly offer two seats to two different people rather than fighting over one entry —
and reserves the seat **against that specific entry** (`status=OFFERED`, `offerExpiresAt`,
`offerToken`), held so nobody else can buy it during the window. The offer email is enqueued in the
same transaction. `waitlist-cascade.ts` (5 users, one cancellation, offers left to expire) shows the
offer walking `W1→W2→W3→W4→W5` in order with never more than one live offer and the seat never
double-sold.

## Time-limited offers & their races

The offer token is validated **inside the claiming transaction**, after the entry row is locked. So
if the expiry sweep flips the entry to `EXPIRED` at the same millisecond the user submits, one of the
two takes the row lock first: the accepter sees a non-`OFFERED` status and loses, or converts and the
sweep then sees `CONVERTED` and skips. Exactly one outcome wins. The sweep is idempotent (re-lock +
re-check), so running it twice cannot skip a person or double-offer. The remaining edges are handled
in one place each: queue empties mid-cascade → seat returns to general availability; same user twice →
partial unique index; withdraw while offered → release + cascade; show starts before expiry → cancel
the offer, no email; on the waitlist *and* holding a seat → cannot convert both (checked at accept).

## Tradeoffs & what I'd do differently

- **In-process scheduler + in-memory rate limiter.** Ideal for one long-lived process (why
  Render/Railway, not Vercel); a multi-node deploy would put the workers behind a leader lock, the
  limiter behind Redis, and the SSE bus on Postgres `LISTEN/NOTIFY` (behind its existing interface).
- **The partial index is belt-and-suspenders.** With one row per seat, `UNIQUE(showId, seatId)` +
  row locks are the operative guarantee; the index states intent and would catch a future refactor.
- **Payments are out of scope**, so a hold converts straight to a booking. A real flow adds a
  `PENDING_PAYMENT` state between hold and `CONFIRMED` — the hold lifecycle already models it.
- With more time: pinch-zoom polish and a Playwright end-to-end pass over the booking journey.

_Proof scripts: `scripts/concurrency/{single-seat,multi-seat,ttl-race}.ts`,
`scripts/waitlist-cascade.ts`; output in `docs/proof/`._
