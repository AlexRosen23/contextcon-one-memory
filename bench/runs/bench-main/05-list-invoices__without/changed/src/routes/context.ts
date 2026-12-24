import { Unauthorized } from "../errors.js";
import type { Actor, Deps } from "../store.js";

export interface RequestContext extends Actor {
  params: Readonly<Record<string, string>>;
  /** Query-string parameters. Absent when the request has none. */
  query?: Readonly<Record<string, string>>;
  body: unknown;
  idempotency_key: string | undefined;
  deps: Deps;
}

export function requireActor(ctx: RequestContext): void {
  if (ctx.actor_id === "") {
    throw new Unauthorized("Credentials are missing or invalid.");
  }
}
