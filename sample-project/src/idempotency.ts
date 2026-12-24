/** Idempotent mutating requests (ADR-0005). */
import { createHash } from "node:crypto";
import { now } from "./clock.js";
import { IdempotencyKeyRequired, IdempotencyKeyReused } from "./errors.js";
import type { Response } from "./http/respond.js";
import type { Deps, IdempotencyScope, Store } from "./store.js";

/** JSON with object keys sorted, so equal bodies serialise identically. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item ?? null)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const members = Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => `${JSON.stringify(key)}:${canonicalJson(inner)}`);
    return `{${members.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function fingerprint(body: unknown): string {
  return createHash("sha256").update(canonicalJson(body)).digest("hex");
}

export interface IdempotentRequest {
  actor_id: string;
  endpoint: string;
  key: string | undefined;
  body: unknown;
}

/**
 * Does the work once per (actor, endpoint, key). The key record is written in the same
 * transaction as the work; a repeat returns the stored response.
 */
export async function runIdempotent(
  deps: Deps,
  request: IdempotentRequest,
  work: (store: Store) => Promise<Response>,
): Promise<Response> {
  const { actor_id, endpoint, key } = request;
  if (key === undefined || key === "") {
    throw new IdempotencyKeyRequired("This request needs an Idempotency-Key header.");
  }
  const scope: IdempotencyScope = { actor_id, endpoint, key };
  const request_fingerprint = fingerprint(request.body);

  return deps.transaction(async (store) => {
    await store.lockIdempotencyScope(scope);
    const stored = await store.findIdempotencyRecord(scope);
    if (stored !== null) {
      if (stored.request_fingerprint !== request_fingerprint) {
        throw new IdempotencyKeyReused("This key was already used with a different body.", {
          endpoint,
        });
      }
      return { status: stored.response_status, body: stored.response_body };
    }
    const response = await work(store);
    await store.saveIdempotencyRecord({
      ...scope,
      request_fingerprint,
      response_status: response.status,
      response_body: response.body,
      created_at: now(),
    });
    return response;
  });
}
