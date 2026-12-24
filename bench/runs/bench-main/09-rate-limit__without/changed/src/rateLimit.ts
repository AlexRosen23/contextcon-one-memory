/**
 * Per-actor rate limiting, as a token bucket: an actor may burst up to `capacity` requests,
 * and the allowance refills steadily at `capacity` per `window_seconds`.
 *
 * Buckets live in this process. Each instance of the service counts on its own, and a
 * restart gives every actor a full allowance.
 */
import { now } from "./clock.js";
import { invariant, RateLimited } from "./errors.js";

export interface RateLimit {
  capacity: number;
  window_seconds: number;
}

export interface RateLimiter {
  /** Takes one request from the actor's allowance, or throws `RateLimited`. */
  consume(actor_id: string): void;
}

export const defaultRateLimit: RateLimit = { capacity: 120, window_seconds: 60 };

interface Bucket {
  /** In 1/window_seconds of a request, so the arithmetic stays in whole numbers. */
  credit: number;
  updated_at_seconds: number;
}

const isPositiveInteger = (value: number): boolean => Number.isInteger(value) && value > 0;

export function createRateLimiter(limit: RateLimit = defaultRateLimit): RateLimiter {
  const { capacity, window_seconds } = limit;
  invariant(isPositiveInteger(capacity), "rate limit capacity must be a positive integer");
  invariant(isPositiveInteger(window_seconds), "rate limit window must be a positive integer");

  const fullCredit = capacity * window_seconds;
  const buckets = new Map<string, Bucket>();

  return {
    consume(actor_id) {
      const at = Date.parse(now()) / 1000;
      const bucket = buckets.get(actor_id) ?? { credit: fullCredit, updated_at_seconds: at };
      const elapsed = Math.max(0, at - bucket.updated_at_seconds);
      const credit = Math.min(fullCredit, bucket.credit + elapsed * capacity);

      // A rejected request costs nothing, so retrying early does not push the wait back.
      const admitted = credit >= window_seconds;
      buckets.set(actor_id, {
        credit: admitted ? credit - window_seconds : credit,
        updated_at_seconds: at,
      });
      if (!admitted) {
        throw new RateLimited(Math.ceil((window_seconds - credit) / capacity));
      }
    },
  };
}
