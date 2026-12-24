import { describe, expect, it } from "vitest";
import {
  AppError,
  CurrencyMismatch,
  Forbidden,
  IdempotencyKeyRequired,
  IdempotencyKeyReused,
  InternalError,
  InvalidRequest,
  InvoiceAlreadyPaid,
  NotFound,
  RateLimited,
  Unauthorized,
  UnknownField,
  assertNever,
  invariant,
} from "./errors.js";

describe("AppError", () => {
  it.each([
    [InvalidRequest, "invalid_request", 400],
    [UnknownField, "unknown_field", 400],
    [IdempotencyKeyRequired, "idempotency_key_required", 400],
    [Unauthorized, "unauthorized", 401],
    [Forbidden, "forbidden", 403],
    [NotFound, "not_found", 404],
    [InvoiceAlreadyPaid, "invoice_already_paid", 409],
    [IdempotencyKeyReused, "idempotency_key_reused", 409],
    [CurrencyMismatch, "currency_mismatch", 422],
    [RateLimited, "rate_limited", 429],
    [InternalError, "internal_error", 500],
  ])("fixes the code and status of %o", (Subclass, code, status) => {
    const error = new Subclass("nope", { id: "inv_1" });
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code, status, details: { id: "inv_1" } });
  });
});

describe("invariant", () => {
  it("passes when the condition holds and fails when it does not", () => {
    expect(() => invariant(true, "fine")).not.toThrow();
    expect(() => invariant(false, "broken")).toThrow("broken");
  });
});

describe("assertNever", () => {
  it("fails on a value that should be impossible", () => {
    expect(() => assertNever("surprise" as never)).toThrow("surprise");
  });
});
