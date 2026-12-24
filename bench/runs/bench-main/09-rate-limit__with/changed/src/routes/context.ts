import { RateLimited, Unauthorized } from "../errors.js";
import { logger } from "../logger.js";
import type { Actor, Deps } from "../store.js";

export interface RequestContext extends Actor {
  params: Readonly<Record<string, string>>;
  body: unknown;
  idempotency_key: string | undefined;
  deps: Deps;
}

/** Every handler starts here: the caller must be known and within its allowance. */
export function requireActor(ctx: RequestContext): void {
  if (ctx.actor_id === "") {
    throw new Unauthorized("Credentials are missing or invalid.");
  }
  const retry_after_seconds = ctx.deps.rateLimiter.take(ctx.actor_id);
  if (retry_after_seconds > 0) {
    logger.warn("request rate limited", {
      event: "request_rate_limited",
      request_id: ctx.request_id,
      actor_id: ctx.actor_id,
      retry_after_seconds,
    });
    throw new RateLimited(`Too many requests. Retry after ${retry_after_seconds} seconds.`, {
      retry_after_seconds,
    });
  }
}
