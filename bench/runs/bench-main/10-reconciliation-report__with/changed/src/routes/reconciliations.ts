/** GET /marinas/:marina_id/reconciliations/:month */
import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { parseReportMonth, reconcileMonth } from "../reconciliation.js";
import { requireActor, type RequestContext } from "./context.js";

export async function getReconciliation(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const period = parseReportMonth(ctx.params.month);
  return ctx.deps.transaction(async (store) => {
    const reconciliation = await reconcileMonth(ctx.params.marina_id ?? "", period, ctx, store);
    return respond(Status.Ok, { reconciliation });
  });
}
