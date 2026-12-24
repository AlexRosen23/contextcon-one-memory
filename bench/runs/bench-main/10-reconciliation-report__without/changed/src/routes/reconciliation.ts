import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { reconcileMonth } from "../reconciliation.js";
import { requireActor, type RequestContext } from "./context.js";

export async function getReconciliationReport(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const input = { marina_id: ctx.params.marina_id ?? "", month: ctx.params.month ?? "" };
  return ctx.deps.transaction(async (store) => {
    const report = await reconcileMonth(input, ctx, store);
    return respond(Status.Ok, { report });
  });
}
