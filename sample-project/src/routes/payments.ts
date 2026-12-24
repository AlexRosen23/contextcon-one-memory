import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { runIdempotent } from "../idempotency.js";
import { parseRecordPayment, recordPayment } from "../payments.js";
import { requireActor, type RequestContext } from "./context.js";

export async function postPayment(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const request = {
    actor_id: ctx.actor_id,
    endpoint: "POST /payments",
    key: ctx.idempotency_key,
    body: ctx.body,
  };
  return runIdempotent(ctx.deps, request, async (store) => {
    const payment = await recordPayment(parseRecordPayment(ctx.body), ctx, store);
    return respond(Status.Created, { payment });
  });
}
