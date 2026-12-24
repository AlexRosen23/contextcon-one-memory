/** Per-actor token bucket. State is held in this process, so each instance meters on its own. */
import { now } from "./clock.js";
import { invariant } from "./errors.js";

export interface RateLimitPolicy {
  /** The most requests an actor can make in one burst, and the number refilled per window. */
  max_requests: number;
  window_seconds: number;
}

export const DEFAULT_RATE_LIMIT: RateLimitPolicy = { max_requests: 120, window_seconds: 60 };

export interface RateLimiter {
  /** Spends one request. Returns 0 if admitted, else the whole seconds until one will be. */
  take(actor_id: string): number;
}

interface Bucket {
  /** In units of 1/window_seconds of a request, which keeps the arithmetic in integers. */
  credit: number;
  refilled_at: string;
}

export function createRateLimiter(policy: RateLimitPolicy = DEFAULT_RATE_LIMIT): RateLimiter {
  const { max_requests, window_seconds } = policy;
  invariant(
    Number.isInteger(max_requests) && max_requests > 0,
    "max_requests must be a positive integer",
  );
  invariant(
    Number.isInteger(window_seconds) && window_seconds > 0,
    "window_seconds must be a positive integer",
  );
  const capacity = max_requests * window_seconds;
  const buckets = new Map<string, Bucket>();

  return {
    take(actor_id) {
      const current = now();
      const bucket = buckets.get(actor_id) ?? { credit: capacity, refilled_at: current };
      const elapsed = Math.max(0, (Date.parse(current) - Date.parse(bucket.refilled_at)) / 1000);
      const credit = Math.min(capacity, bucket.credit + elapsed * max_requests);
      const admitted = credit >= window_seconds;
      buckets.set(actor_id, {
        credit: admitted ? credit - window_seconds : credit,
        refilled_at: current,
      });
      return admitted ? 0 : Math.ceil((window_seconds - credit) / max_requests);
    },
  };
}
