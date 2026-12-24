import { parseTransferBerth, transferBerth } from "../berthTransfers.js";
import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { runIdempotent } from "../idempotency.js";
import { requireActor, type RequestContext } from "./context.js";

export async function postBerthTransfer(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const invoice_id = ctx.params.invoice_id ?? "";
  const request = {
    actor_id: ctx.actor_id,
    endpoint: "POST /invoices/:invoice_id/berth-transfers",
    key: ctx.idempotency_key,
    // The id is part of the fingerprint: one key must not replay across invoices.
    body: { invoice_id, body: ctx.body },
  };
  return runIdempotent(ctx.deps, request, async (store) => {
    const result = await transferBerth(invoice_id, parseTransferBerth(ctx.body), ctx, store);
    return respond(Status.Created, result);
  });
}
