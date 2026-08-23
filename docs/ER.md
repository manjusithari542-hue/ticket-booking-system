# Entity–Relationship diagram

Money is stored as `Int` minor units (paise) everywhere; all timestamps are `timestamptz` (UTC).
The `ShowSeat` row is the single lockable source of truth for seat state.

```mermaid
erDiagram
  User ||--o{ Booking : places
  User ||--o{ WaitlistEntry : joins
  User ||--o{ ShowSeat : "holds (heldByUserId)"
  User ||--o{ Show : organises

  Venue ||--o{ SeatLayout : has
  Venue ||--o{ SeatCategory : defines
  Venue ||--o{ Show : hosts

  SeatLayout ||--o{ Seat : contains
  SeatCategory ||--o{ Seat : classifies
  SeatCategory ||--o{ ShowCategoryPrice : priced_by
  SeatLayout ||--o{ Show : "used by"

  Show ||--o{ ShowCategoryPrice : has
  Show ||--o{ ShowSeat : materialises
  Show ||--o{ Booking : for
  Show ||--o{ WaitlistEntry : for
  Show ||--o{ SeatEvent : emits

  Seat ||--o{ ShowSeat : instantiated_as
  ShowSeat ||--o{ BookingSeat : sold_as
  ShowSeat }o--o| WaitlistEntry : "reserved for offer"

  Booking ||--o{ BookingSeat : includes

  User {
    string id PK
    string email UK
    string name
    string passwordHash
    enum   role "CUSTOMER|ORGANISER|ADMIN"
  }
  Venue {
    string id PK
    string name
    string city
    string timezone "IANA, display only"
  }
  SeatLayout { string id PK  string venueId FK  string name }
  SeatCategory { string id PK  string venueId FK  string name  int rank }
  Seat {
    string id PK
    string layoutId FK
    string categoryId FK
    string section
    string rowLabel
    int    seatNumber
    int    gridX "aisles are gaps in x"
    int    gridY
    bool   isAccessible
  }
  Show {
    string id PK
    string title
    enum   kind "MOVIE|CONCERT"
    string venueId FK
    string layoutId FK
    string organiserId FK
    datetime startsAt "timestamptz"
    enum   status "DRAFT|PUBLISHED|CANCELLED|COMPLETED"
  }
  ShowCategoryPrice {
    string id PK
    string showId FK
    string categoryId FK
    int    priceMinor "paise"
    enum   currency
  }
  ShowSeat {
    string id PK
    string showId FK
    string seatId FK
    string categoryId FK
    enum   status "AVAILABLE|HELD|BOOKED"
    int    priceMinor
    string heldByUserId FK "nullable"
    datetime heldUntil "nullable; live iff > now()"
    string holdToken "nullable; shared per multi-seat hold"
    datetime holdExtendedAt "nullable; extend-once"
    string reservedForEntryId "nullable; waitlist offer"
  }
  Booking {
    string id PK
    string bookingRef UK
    string userId FK
    string showId FK
    enum   status "CONFIRMED|CANCELLED"
    enum   source "DIRECT|WAITLIST_OFFER"
    int    totalMinor
    datetime scannedAt "nullable; ticket scan"
  }
  BookingSeat {
    string id PK
    string bookingId FK
    string showSeatId FK
    int    priceMinor
    string seatLabel
  }
  WaitlistEntry {
    string id PK
    string showId FK
    string categoryId FK
    string userId FK
    int    position
    enum   status "WAITING|OFFERED|CONVERTED|EXPIRED|WITHDRAWN"
    string offerToken UK "nullable"
    datetime offerExpiresAt "nullable"
  }
  OutboxEvent {
    string id PK
    string type
    enum   status "PENDING|PROCESSING|SENT|FAILED|DEAD"
    json   payload
    int    attempts
    datetime nextAttemptAt
    string providerMessageId "idempotent dispatch"
    string dedupeKey UK
  }
  SeatEvent {
    bigint id PK "monotonic SSE version v"
    string showId FK
    string seatId
    enum   status
  }
  IdempotencyKey {
    string id PK
    string userId FK
    string scope "hold|booking"
    string key
    json   responseBody
  }
  AuditLog { string id PK  string action  string entityType  string entityId }
```

### Constraints beyond the schema (`prisma/constraints.sql`)

- `one_live_claim_per_seat` — partial unique index on `ShowSeat(showId, seatId) WHERE status IN ('HELD','BOOKED')`, reinforcing the `UNIQUE(showId, seatId)` no-oversell invariant.
- `one_active_waitlist_per_user` — partial unique on `WaitlistEntry(showId, categoryId, userId) WHERE status IN ('WAITING','OFFERED')` (a user can't queue twice, but may rejoin after leaving).
- `one_offer_reservation_per_seat` — a seat is reserved against at most one entry.
- CHECK: a `BOOKED` seat carries no hold state.
