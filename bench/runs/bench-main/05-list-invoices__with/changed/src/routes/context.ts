import { Unauthorized } from "../errors.js";
import type { Actor, Deps } from "../store.js";

export interface RequestContext extends Actor {
  params: Readonly<Record<string, string>>;
  /** Parsed query string. Absent means there was none. */
  query?: Readonly<Record<string, unknown>>;
  body: unknown;
  idempotency_key: string | undefined;
  deps: Deps;
}

export function requireActor(ctx: RequestContext): void {
  if (ctx.actor_id === "") {
    throw new Unauthorized("Credentials are missing or invalid.");
  }
}
