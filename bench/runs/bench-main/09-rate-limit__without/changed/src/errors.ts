export type ErrorDetails = Record<string, unknown>;

export abstract class AppError extends Error {
  abstract readonly code: string;
  abstract readonly status: number;
  readonly details: ErrorDetails | undefined;
  /** HTTP headers the response must carry. */
  readonly headers: Readonly<Record<string, string>> | undefined;

  constructor(message: string, details?: ErrorDetails) {
    super(message);
    this.name = new.target.name;
    this.details = details;
  }
}

export class InvalidRequest extends AppError {
  readonly code = "invalid_request";
  readonly status = 400;
}

export class UnknownField extends AppError {
  readonly code = "unknown_field";
  readonly status = 400;
}

export class IdempotencyKeyRequired extends AppError {
  readonly code = "idempotency_key_required";
  readonly status = 400;
}

export class Unauthorized extends AppError {
  readonly code = "unauthorized";
  readonly status = 401;
}

export class Forbidden extends AppError {
  readonly code = "forbidden";
  readonly status = 403;
}

export class NotFound extends AppError {
  readonly code = "not_found";
  readonly status = 404;
}

export class InvoiceAlreadyPaid extends AppError {
  readonly code = "invoice_already_paid";
  readonly status = 409;
}

export class IdempotencyKeyReused extends AppError {
  readonly code = "idempotency_key_reused";
  readonly status = 409;
}

export class CurrencyMismatch extends AppError {
  readonly code = "currency_mismatch";
  readonly status = 422;
}

export class RateLimited extends AppError {
  readonly code = "rate_limited";
  readonly status = 429;
  override readonly headers: Readonly<Record<string, string>>;

  constructor(readonly retry_after_seconds: number) {
    const unit = retry_after_seconds === 1 ? "second" : "seconds";
    super(`Too many requests. Retry after ${retry_after_seconds} ${unit}.`, {
      retry_after_seconds,
    });
    this.headers = { "Retry-After": String(retry_after_seconds) };
  }
}

export class InternalError extends AppError {
  readonly code = "internal_error";
  readonly status = 500;
}

/** For programmer mistakes no caller can act on. */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Invariant violated: ${message}`);
  }
}

/** For branches the type checker proves unreachable. */
export function assertNever(value: never): never {
  throw new Error(`Unreachable value: ${String(value)}`);
}
