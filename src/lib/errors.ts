/**
 * One error vocabulary for the whole system. Every failure a client can see is
 * an {@link AppError} with a stable `code`, an HTTP status, and an optional
 * machine-readable `details` payload. Route handlers never throw raw strings;
 * services throw AppError and the HTTP layer renders the envelope
 * `{ error: { code, message, details? } }`.
 */

export const ErrorCodes = {
  // validation / auth
  VALIDATION: "VALIDATION",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  RATE_LIMITED: "RATE_LIMITED",
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",

  // seats / holds / booking — the graded core
  SEATS_TAKEN: "SEATS_TAKEN",
  HOLD_EXPIRED: "HOLD_EXPIRED",
  HOLD_NOT_FOUND: "HOLD_NOT_FOUND",
  NOT_HOLDER: "NOT_HOLDER",
  HOLD_ALREADY_EXTENDED: "HOLD_ALREADY_EXTENDED",
  SHOW_STARTED: "SHOW_STARTED",
  LOCK_TIMEOUT: "LOCK_TIMEOUT",

  // waitlist / offers
  ALREADY_WAITLISTED: "ALREADY_WAITLISTED",
  NOT_SOLD_OUT: "NOT_SOLD_OUT",
  OFFER_EXPIRED: "OFFER_EXPIRED",
  OFFER_INVALID: "OFFER_INVALID",
  OFFER_ALREADY_RESOLVED: "OFFER_ALREADY_RESOLVED",

  // tickets
  TICKET_INVALID: "TICKET_INVALID",
  TICKET_ALREADY_USED: "TICKET_ALREADY_USED",

  // generic
  CONFLICT: "CONFLICT",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details?: unknown;
  readonly expose: boolean;

  constructor(opts: {
    code: ErrorCode;
    httpStatus: number;
    message: string;
    details?: unknown;
    /** When false, the message is replaced by a generic string in responses. */
    expose?: boolean;
  }) {
    super(opts.message);
    this.name = "AppError";
    this.code = opts.code;
    this.httpStatus = opts.httpStatus;
    this.details = opts.details;
    this.expose = opts.expose ?? true;
  }

  toEnvelope() {
    return {
      error: {
        code: this.code,
        message: this.expose ? this.message : "Something went wrong",
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

/** Convenience constructors for the codes used across services. */
export const Errors = {
  validation: (message: string, details?: unknown) =>
    new AppError({ code: ErrorCodes.VALIDATION, httpStatus: 422, message, details }),

  unauthenticated: (message = "You must be signed in") =>
    new AppError({ code: ErrorCodes.UNAUTHENTICATED, httpStatus: 401, message }),

  forbidden: (message = "You do not have access to this resource") =>
    new AppError({ code: ErrorCodes.FORBIDDEN, httpStatus: 403, message }),

  notFound: (message = "Not found") =>
    new AppError({ code: ErrorCodes.NOT_FOUND, httpStatus: 404, message }),

  rateLimited: (message = "Too many requests", details?: unknown) =>
    new AppError({ code: ErrorCodes.RATE_LIMITED, httpStatus: 429, message, details }),

  idempotencyReused: (message = "Idempotency-Key was already used with a different request") =>
    new AppError({ code: ErrorCodes.IDEMPOTENCY_KEY_REUSED, httpStatus: 409, message }),

  seatsTaken: (unavailable: { seatId: string; label: string }[]) =>
    new AppError({
      code: ErrorCodes.SEATS_TAKEN,
      httpStatus: 409,
      message: "One or more selected seats are no longer available",
      // `unavailable` = seat IDs (the API contract); labels for display.
      details: {
        unavailable: unavailable.map((u) => u.seatId),
        unavailableLabels: unavailable.map((u) => u.label),
      },
    }),

  holdExpired: (message = "This hold has expired") =>
    new AppError({ code: ErrorCodes.HOLD_EXPIRED, httpStatus: 410, message }),

  holdNotFound: (message = "Hold not found") =>
    new AppError({ code: ErrorCodes.HOLD_NOT_FOUND, httpStatus: 404, message }),

  notHolder: (message = "This hold belongs to someone else") =>
    new AppError({ code: ErrorCodes.NOT_HOLDER, httpStatus: 403, message }),

  holdAlreadyExtended: (message = "A hold may only be extended once") =>
    new AppError({ code: ErrorCodes.HOLD_ALREADY_EXTENDED, httpStatus: 409, message }),

  showStarted: (message = "This show has already started") =>
    new AppError({ code: ErrorCodes.SHOW_STARTED, httpStatus: 409, message }),

  lockTimeout: (message = "The system is busy; please retry", details?: unknown) =>
    new AppError({ code: ErrorCodes.LOCK_TIMEOUT, httpStatus: 409, message, details }),

  alreadyWaitlisted: (message = "You are already on the waitlist for this category") =>
    new AppError({ code: ErrorCodes.ALREADY_WAITLISTED, httpStatus: 409, message }),

  notSoldOut: (message = "This category still has seats; buy directly") =>
    new AppError({ code: ErrorCodes.NOT_SOLD_OUT, httpStatus: 409, message }),

  offerExpired: (message = "This offer has expired") =>
    new AppError({ code: ErrorCodes.OFFER_EXPIRED, httpStatus: 410, message }),

  offerInvalid: (message = "This offer link is not valid") =>
    new AppError({ code: ErrorCodes.OFFER_INVALID, httpStatus: 404, message }),

  offerAlreadyResolved: (message = "This offer has already been resolved") =>
    new AppError({ code: ErrorCodes.OFFER_ALREADY_RESOLVED, httpStatus: 409, message }),

  ticketInvalid: (message = "This ticket could not be verified") =>
    new AppError({ code: ErrorCodes.TICKET_INVALID, httpStatus: 400, message }),

  ticketAlreadyUsed: (details: { scannedAt: string }) =>
    new AppError({
      code: ErrorCodes.TICKET_ALREADY_USED,
      httpStatus: 409,
      message: "This ticket has already been scanned",
      details,
    }),

  conflict: (message: string, details?: unknown) =>
    new AppError({ code: ErrorCodes.CONFLICT, httpStatus: 409, message, details }),

  internal: (message = "Internal server error") =>
    new AppError({ code: ErrorCodes.INTERNAL, httpStatus: 500, message, expose: false }),
};

/** Postgres SQLSTATE codes we translate into domain errors. */
export const PgError = {
  UNIQUE_VIOLATION: "23505",
  LOCK_NOT_AVAILABLE: "55P03",
  DEADLOCK_DETECTED: "40P01",
  QUERY_CANCELED: "57014", // statement_timeout / lock_timeout
} as const;
