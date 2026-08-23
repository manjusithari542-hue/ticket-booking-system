# EXPLAIN.md — the five mechanisms you must be able to defend

Not requested by the brief. This is for you, the candidate: a plain-language walkthrough of the five
hardest things in this codebase, where each lives, what breaks without it, and the question an
interviewer will ask next. If you can talk through these five, you can defend the whole submission.

---

## 1. Deterministic lock ordering (why multi-seat holds never deadlock)

**What it is.** When you hold seats D4–D7, the service first **sorts the seat IDs**, then locks the
whole set in a single `SELECT … ORDER BY "seatId" FOR UPDATE`. Two people grabbing D4→D7 and D7→D4 at
once would classically deadlock: T1 locks D4 and waits for D7 while T2 holds D7 and waits for D4.
Because *every* transaction locks in the same ascending order, that cycle can't form — whoever gets
D4 first also gets D7 first; the other simply waits, then fails cleanly.

**Where.** [`src/server/holds/service.ts:55`](src/server/holds/service.ts) (the `.sort()`) and
[`:93`](src/server/holds/service.ts) (`FOR UPDATE OF ss`). Proven by
[`scripts/concurrency/multi-seat.ts`](scripts/concurrency/multi-seat.ts) → **0 deadlocks**.

**What breaks without it.** Remove the sort and fire overlapping reversed requests: Postgres detects
a cycle and kills one transaction with `40P01 deadlock detected`. Users see random 500s under load.

**Interviewer follow-up.** *"Does `ORDER BY … FOR UPDATE` really acquire locks in that order?"* — The
guarantee comes from *all* transactions issuing the identical ordered request, so acquisition order
is consistent across them and no cycle exists; the empirical proof (zero `40P01` across many reversed
runs) backs it up. For an ironclad version you'd lock rows one-by-one in sorted order.

## 2. The TTL predicate (expiry without a cron job)

**What it is.** A hold is "live" only while `heldUntil > now()`. Availability is computed in SQL with
a `CASE` that treats a `HELD` row whose timestamp has passed as `AVAILABLE`. So a seat frees the
instant its TTL passes — no scheduler required. The reaper only tidies rows and pushes the real-time
update; correctness doesn't depend on it.

**Where.** [`src/server/seatmap/get-seatmap.ts:61`](src/server/seatmap/get-seatmap.ts) (the predicate),
and the same check inside the claim transaction in `holds/service.ts`. Proven by
[`ttl-race.ts`](scripts/concurrency/ttl-race.ts), which runs **with the reaper stopped**.

**What breaks without it** (i.e. if you trusted a cron to flip statuses): for up to a full interval a
seat nobody holds still shows as taken, and — worse — a booking could convert a hold the cron hasn't
yet expired, overselling. The predicate closes that window to zero.

**Interviewer follow-up.** *"Then why keep the reaper at all?"* — Responsiveness for *other* viewers
(it emits the SSE diff) and housekeeping (bounding the number of stale rows). Stopping it degrades UX,
not correctness — which is exactly what the ttl-race proof demonstrates.

## 3. The transactional outbox (no fire-and-forget email)

**What it is.** The booking row and an `OutboxEvent` row commit in the *same* transaction. A separate
worker drains the outbox: it claims a batch with `FOR UPDATE SKIP LOCKED`, sends via the email
provider, and on failure retries with exponential backoff + jitter (1m/5m/25m/2h/12h), dead-lettering
after 5 attempts. It stores the provider message id so a retry never double-sends.

**Where.** enqueue in [`src/server/bookings/service.ts`](src/server/bookings/service.ts); worker at
[`src/server/outbox/worker.ts:32`](src/server/outbox/worker.ts) (claim) and
[`:6`](src/server/outbox/worker.ts) (backoff). Tested in
[`test/outbox.test.ts`](test/outbox.test.ts).

**What breaks without it.** If you `await sendEmail()` inside the request handler: the email provider
being slow or down makes booking slow or fail, and a crash after `COMMIT` but before the send loses
the ticket silently. The outbox makes the booking atomic and the email eventually-consistent and
observable (the admin screen shows dead letters with a retry button).

**Interviewer follow-up.** *"Two workers, same event?"* — `SKIP LOCKED` means each row is claimed by
exactly one worker; the `PROCESSING` state + stale-reclaim handles a crashed worker; the stored
message id makes dispatch idempotent.

## 4. The waitlist offer cascade (fair, race-free reallocation)

**What it is.** When a booking cancels, each freed seat claims the head of its category's FIFO queue
with `FOR UPDATE SKIP LOCKED`, **reserves the seat against that specific entry** (so nobody else can
buy it during the offer window), and emails a single-use, time-limited link. On expiry the same
primitive walks to the next person; the sweep is idempotent. Crucially, `acceptOffer` validates the
offer token **inside** the row-locked claiming transaction, so an accept racing an expiry has exactly
one winner.

**Where.** [`src/server/waitlist/cascade.ts:40`](src/server/waitlist/cascade.ts) (head claim +
reservation); accept's in-transaction token check at
[`src/server/offers/service.ts:81`](src/server/offers/service.ts). Proven by
[`scripts/waitlist-cascade.ts`](scripts/waitlist-cascade.ts) and
[`test/waitlist.test.ts`](test/waitlist.test.ts).

**What breaks without it.** Without `SKIP LOCKED`, two simultaneous cancellations fight over one queue
entry (one blocks, or both try to offer the same person). Without reserving the seat, an "offer" is a
lie — a walk-up buyer can take the seat you emailed. Without the in-transaction token check, accept
and expiry can both "win" → a double-sold seat.

**Interviewer follow-up.** *"User is on the waitlist and also holding a seat — what stops them getting
two?"* — Enforced in one place: `acceptOffer` rejects if the user has a live hold in that
(show, category). Decided rule, single enforcement point.

## 5. The signed QR (a ticket you can't forge)

**What it is.** The QR encodes `bookingRef.HMAC(bookingRef, QR_SECRET)`, not a database id. Anyone can
read the reference, but without the secret they can't produce a valid signature, so they can't print a
working ticket. Verification is a **constant-time** comparison, and the first scan marks the booking
`scannedAt`; a second scan is rejected with the first scan's timestamp.

**Where.** sign at [`src/server/tickets/token.ts:12`](src/server/tickets/token.ts), verify at
[`:26`](src/server/tickets/token.ts) (`timingSafeEqual`); scan flip in
[`src/server/tickets/verify.ts`](src/server/tickets/verify.ts). Tested in
[`test/tickets.test.ts`](test/tickets.test.ts) (valid / tampered / already-used).

**What breaks without it.** Encode a raw `bookingRef` or DB id and anyone can guess/print tickets. Use
`===` instead of `timingSafeEqual` and you leak signature bytes to a timing attack. Skip the scan flip
and one QR admits an unlimited crowd.

**Interviewer follow-up.** *"Why HMAC and not a JWT?"* — Either works; a short JWT with `exp` at
showtime adds built-in expiry. HMAC-over-`bookingRef` is the minimal thing that meets the bar
(unforgeable, verifiable, revocable by looking up the booking), which is why it's the default here.
