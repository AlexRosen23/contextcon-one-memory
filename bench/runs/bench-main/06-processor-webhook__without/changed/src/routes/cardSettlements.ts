import { parseCardSettlement, settlementEntryId } from "../cardSettlements.js";
import { AppError, IdempotencyKeyReused } from "../errors.js";
import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { logger } from "../logger.js";
import { recordPayment } from "../payments.js";
import { requireActor, type RequestContext } from "./context.js";

/**
 * Records a settled card payment. The host must verify that the notification really came
 * from the processor before building `ctx`; this handler cannot tell.
 *
 * Every delivery of a recorded settlement gets the same 200. A settlement that cannot be
 * recorded is answered with an error, so the processor keeps it and retries.
 */
export async function postCardSettlement(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  let settlement_id: string | undefined;
  let invoice_id: string | undefined;
  try {
    const settlement = parseCardSettlement(ctx.body);
    ({ settlement_id, invoice_id } = settlement);
    const ledger_entry_id = settlementEntryId(settlement.settlement_id);
    const acknowledged = respond(Status.Ok, {
      settlement: { settlement_id, invoice_id, ledger_entry_id },
    });

    return await ctx.deps.transaction(async (store) => {
      // Simultaneous deliveries queue here, so the second one sees the first one's entry.
      await store.lockIdempotencyScope({
        actor_id: "card_processor",
        endpoint: "POST /card-settlements",
        key: settlement.settlement_id,
      });
      const recorded = await store.findLedgerEntry(ledger_entry_id);
      if (recorded === null) {
        await recordPayment(settlement, ctx, store, ledger_entry_id);
      } else if (
        recorded.invoice_id !== settlement.invoice_id ||
        recorded.amount_minor !== -settlement.amount_minor ||
        recorded.currency !== settlement.currency
      ) {
        throw new IdempotencyKeyReused("This settlement was already recorded differently.", {
          settlement_id,
        });
      }
      return acknowledged;
    });
  } catch (error) {
    // Money has moved at the processor. Someone must see this if retries never succeed.
    logger.error("could not record card settlement", {
      event: "card_settlement_rejected",
      request_id: ctx.request_id,
      actor_id: ctx.actor_id,
      settlement_id,
      invoice_id,
      code: error instanceof AppError ? error.code : "internal_error",
    });
    throw error;
  }
}
