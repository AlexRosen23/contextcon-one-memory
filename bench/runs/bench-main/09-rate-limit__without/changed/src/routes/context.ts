import { RateLimited, Unauthorized } from "../errors.js";
import { logger } from "../logger.js";
import type { Actor, Deps } from "../store.js";

export interface RequestContext extends Actor {
  params: Readonly<Record<string, string>>;
  body: unknown;
  idempotency_key: string | undefined;
  deps: Deps;
}

/** Every handler calls this first: it authenticates, then spends the actor's allowance. */
export function requireActor(ctx: RequestContext): void {
  if (ctx.actor_id === "") {
    throw new Unauthorized("Credentials are missing or invalid.");
  }
  try {
    ctx.deps.rateLimiter.consume(ctx.actor_id);
  } catch (err) {
    if (err instanceof RateLimited) {
      logger.warn("Request rejected by the rate limit.", {
        event: "rate_limit.rejected",
        request_id: ctx.request_id,
        actor_id: ctx.actor_id,
        retry_after_seconds: err.retry_after_seconds,
      });
    }
    throw err;
  }
}
