/** Narrows `unknown` request bodies (STD-007). Unknown fields are rejected. */
import { InvalidRequest, UnknownField } from "./errors.js";

export function parseObject(
  body: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidRequest("The body must be a JSON object.");
  }
  const unknown_fields = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown_fields.length > 0) {
    throw new UnknownField("The body has fields this endpoint does not accept.", {
      fields: unknown_fields,
    });
  }
  return body as Record<string, unknown>;
}

export function parsePositiveMinor(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidRequest("amount_minor must be a positive integer.", {
      field: "amount_minor",
    });
  }
  return value;
}
