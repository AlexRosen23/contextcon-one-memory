/**
 * Card settlement notifications. The payload belongs to the processor and its field types
 * have changed before, so unknown fields are ignored and known ones are normalised. Anything
 * ambiguous is refused: a guessed amount is worse than a retry.
 */
import { createHash } from "node:crypto";
import { InvalidRequest } from "./errors.js";
import { isId } from "./ids.js";

export interface CardSettlement {
  settlement_id: string;
  invoice_id: string;
  amount_minor: number;
  currency: string;
}

const invalid = (field: string): InvalidRequest =>
  new InvalidRequest(`The settlement has a missing or unreadable ${field}.`, { field });

function readSettlementId(value: unknown): string {
  if (typeof value === "string" && value !== "") return value;
  // A number past the safe range has already lost digits, so two settlements could collide.
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  throw invalid("settlement_id");
}

/** A whole number of minor units, as a number or a string of digits. "15.00" is not one. */
function readAmountMinor(value: unknown): number {
  const amount = typeof value === "string" && /^[0-9]+$/.test(value) ? Number(value) : value;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) {
    throw invalid("amount_minor");
  }
  return amount;
}

export function parseCardSettlement(body: unknown): CardSettlement {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidRequest("The body must be a JSON object.");
  }
  // These four names are the only assumption about the processor's payload.
  const { settlement_id, invoice_id, amount_minor, currency } = body as Record<string, unknown>;
  if (!isId("inv", invoice_id)) throw invalid("invoice_id");
  if (typeof currency !== "string") throw invalid("currency");
  return {
    settlement_id: readSettlementId(settlement_id),
    invoice_id,
    amount_minor: readAmountMinor(amount_minor),
    currency: currency.toUpperCase(),
  };
}

/**
 * The same settlement always maps to the same ledger entry id. The ledger is never purged,
 * so this holds after idempotency records expire, and the primary key backs it up.
 */
export function settlementEntryId(settlement_id: string): string {
  const digest = createHash("sha256").update(`card_settlement:${settlement_id}`).digest("hex");
  return `led_${digest.slice(0, 32)}`;
}
