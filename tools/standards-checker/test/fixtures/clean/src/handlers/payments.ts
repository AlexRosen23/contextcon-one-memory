// Fixture: compliant handler.
import { now } from "../clock";
import { InvoiceAlreadyPaid } from "../errors";
import type { RequestContext } from "../http/context";
import { respond } from "../http/respond";
import { Status } from "../http/status";
import { logger } from "../logger";

export async function postPayment(ctx: RequestContext): Promise<Response> {
  const body: unknown = ctx.body;
  const payment = { id: "pay_01HQ", amount_minor: 4500, currency: "USD", paid_at: now() };
  if (body === null) {
    throw new InvoiceAlreadyPaid(`Invoice was paid on ${payment.paid_at}.`, { invoice_id: "inv_8812" });
  }
  logger.info("recorded payment", {
    event: "payment_recorded",
    request_id: ctx.request_id,
    actor_id: ctx.actor_id,
    amount_minor: payment.amount_minor,
  });
  return respond(Status.Created, { payment });
}
