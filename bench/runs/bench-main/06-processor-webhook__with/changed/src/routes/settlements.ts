import { AppError } from "../errors.js";
import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { logger } from "../logger.js";
import { parseCardSettlement, recordSettlement, unreadFields } from "../settlements.js";
import { requireActor, type RequestContext } from "./context.js";

/**
 * Receives the card processor's settlement notification. It needs no Idempotency-Key: the
 * settlement id is the key. The caller must already have authenticated the processor.
 */
export async function postCardSettlement(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const fields = { request_id: ctx.request_id, actor_id: ctx.actor_id };
  const unread = unreadFields(ctx.body);
  if (unread.length > 0) {
    logger.warn("settlement has fields we do not read", {
      ...fields,
      event: "settlement_unread_fields",
      unread,
    });
  }
  try {
    const settlement = parseCardSettlement(ctx.body);
    const payment = await ctx.deps.transaction((store) =>
      recordSettlement(settlement, ctx, store),
    );
    return respond(Status.Created, { payment });
  } catch (error) {
    // The processor has the money and will keep retrying, so someone has to look.
    logger.error("could not record settlement", {
      ...fields,
      event: "settlement_rejected",
      code: error instanceof AppError ? error.code : "internal_error",
      details: error instanceof AppError ? error.details : undefined,
    });
    throw error;
  }
}
