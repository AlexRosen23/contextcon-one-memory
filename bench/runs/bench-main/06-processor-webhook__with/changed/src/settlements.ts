/**
 * Card settlement notifications. The payload belongs to the processor, so it is narrowed
 * field by field: nothing is coerced, and fields we do not read are ignored.
 */
import { InvalidRequest, SettlementConflict } from "./errors.js";
import { isId } from "./ids.js";
import { logger } from "./logger.js";
import { parsePositiveMinor } from "./parse.js";
import { recordPayment, type Payment } from "./payments.js";
import type { Actor, Store } from "./store.js";

export interface CardSettlement {
  settlement_id: string;
  invoice_id: string;
  amount_minor: number;
  currency: string;
}

const FIELDS: readonly string[] = ["settlement_id", "invoice_id", "amount_minor", "currency"];

/**
 * Extra fields are not rejected, unlike in our own API's bodies: the processor would retry
 * a settlement forever because it added a field we have no use for.
 */
export function parseCardSettlement(body: unknown): CardSettlement {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidRequest("The body must be a JSON object.");
  }
  const { settlement_id, invoice_id, amount_minor, currency } = body as Record<string, unknown>;
  if (typeof settlement_id !== "string" || !/^\S{1,255}$/.test(settlement_id)) {
    throw new InvalidRequest("settlement_id must be a non-empty string.", {
      field: "settlement_id",
    });
  }
  if (!isId("inv", invoice_id)) {
    throw new InvalidRequest("invoice_id must be an invoice id.", { field: "invoice_id" });
  }
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) {
    throw new InvalidRequest("currency must be an ISO-4217 code.", { field: "currency" });
  }
  return { settlement_id, invoice_id, currency, amount_minor: parsePositiveMinor(amount_minor) };
}

/** Names of payload fields we do not read, so a change on their side shows up in the logs. */
export function unreadFields(body: unknown): string[] {
  if (typeof body !== "object" || body === null) {
    return [];
  }
  return Object.keys(body).filter((key) => !FIELDS.includes(key));
}

/** Records the payment once per settlement; a repeat returns the original payment. */
export async function recordSettlement(
  input: CardSettlement,
  actor: Actor,
  store: Store,
): Promise<Payment> {
  const { settlement_id, invoice_id, amount_minor, currency } = input;
  await store.lockSettlement(settlement_id);
  const seen = await store.findSettlement(settlement_id);
  if (seen !== null) {
    if (
      seen.invoice_id !== invoice_id ||
      seen.amount_minor !== amount_minor ||
      seen.currency !== currency
    ) {
      throw new SettlementConflict("This settlement was already recorded with other details.", {
        settlement_id,
      });
    }
    logger.info("ignored repeat settlement", {
      event: "settlement_repeated",
      request_id: actor.request_id,
      actor_id: actor.actor_id,
      settlement_id,
      invoice_id,
    });
    return {
      id: seen.payment_id,
      ledger_entry_id: seen.ledger_entry_id,
      invoice_id,
      amount_minor,
      currency,
      created_at: seen.created_at,
    };
  }

  const payment = await recordPayment({ invoice_id, amount_minor, currency }, actor, store);
  await store.insertSettlement({
    settlement_id,
    invoice_id,
    amount_minor,
    currency,
    payment_id: payment.id,
    ledger_entry_id: payment.ledger_entry_id,
    created_at: payment.created_at,
  });
  return payment;
}
