/**
 * Moving a boat part-way through a billing period. The invoice and ledger stay as billed
 * (ADR-0006): a transfer is an appended fact, and each berth's share is derived from the
 * transfers on every read, so there is no stored split to drift.
 */
import { now } from "./clock.js";
import { daysBetween, isDay, previousDay } from "./days.js";
import type { BerthTransferRow, InvoiceRow } from "./db/pool.js";
import { BerthTransferConflict, InvalidRequest, NotFound } from "./errors.js";
import { isId, newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { prorateMonthly } from "./money.js";
import { parseObject } from "./parse.js";
import type { Actor, Store } from "./store.js";

const LONGEST_MONTH_DAYS = 31;

export interface TransferBerth {
  to_berth_id: string;
  /** The first day billed to the new berth. */
  effective_on: string;
  period_start_on: string;
  /** The last day of the billing period, inclusive. */
  period_end_on: string;
}

export interface BerthCharge {
  berth_id: string;
  from_on: string;
  to_on: string;
  days: number;
  amount_minor: number;
  currency: string;
}

function parseDay(value: unknown, field: string): string {
  if (!isDay(value)) {
    throw new InvalidRequest(`${field} must be a calendar day, YYYY-MM-DD.`, { field });
  }
  return value;
}

export function parseTransferBerth(body: unknown): TransferBerth {
  const fields = parseObject(body, [
    "to_berth_id",
    "effective_on",
    "period_start_on",
    "period_end_on",
  ]);
  const { to_berth_id } = fields;
  if (!isId("brt", to_berth_id)) {
    throw new InvalidRequest("to_berth_id must be a prefixed id.", { field: "to_berth_id" });
  }
  return {
    to_berth_id,
    effective_on: parseDay(fields.effective_on, "effective_on"),
    period_start_on: parseDay(fields.period_start_on, "period_start_on"),
    period_end_on: parseDay(fields.period_end_on, "period_end_on"),
  };
}

/**
 * Each berth's share of the billed amount, oldest first; empty if the boat never moved.
 * `transfers` must be in `effective_on` order. The shares always sum to the invoice.
 */
export function berthCharges(
  invoice: InvoiceRow,
  transfers: readonly BerthTransferRow[],
): BerthCharge[] {
  const [first] = transfers;
  if (first === undefined) {
    return [];
  }
  const { period_start_on, period_end_on } = first;
  const stays = [
    { berth_id: first.from_berth_id, from_on: period_start_on },
    ...transfers.map((move) => ({ berth_id: move.to_berth_id, from_on: move.effective_on })),
  ].map((stay, index) => {
    const next = transfers[index];
    const to_on = next === undefined ? period_end_on : previousDay(next.effective_on);
    return { ...stay, to_on, days: daysBetween(stay.from_on, to_on) + 1 };
  });
  const shares = prorateMonthly(
    invoice,
    stays.map((stay) => stay.days),
  );
  return stays.map((stay, index) => ({ ...stay, ...shares[index]! }));
}

function checkPeriod(input: TransferBerth): void {
  const { effective_on, period_start_on, period_end_on } = input;
  if (daysBetween(period_start_on, period_end_on) >= LONGEST_MONTH_DAYS) {
    throw new InvalidRequest("A billing period is at most one month.", { period_start_on });
  }
  if (effective_on <= period_start_on || effective_on > period_end_on) {
    throw new InvalidRequest("effective_on must fall after the first day of the period.", {
      field: "effective_on",
    });
  }
}

export async function transferBerth(
  invoice_id: string,
  input: TransferBerth,
  actor: Actor,
  store: Store,
): Promise<{ berth_transfer: BerthTransferRow; berth_charges: BerthCharge[] }> {
  const visible = await findVisibleInvoice(invoice_id, actor, store);
  // Two moves of one boat must not both start from the same berth.
  await store.lockBerthTransfers(visible.id);
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be transferred.", { invoice_id });
  }
  checkPeriod(input);

  const { to_berth_id, effective_on, period_start_on, period_end_on } = input;
  const berth = await store.findBerth(to_berth_id);
  if (berth === null || berth.marina_id !== invoice.marina_id) {
    throw new NotFound("No such berth.", { berth_id: to_berth_id });
  }

  const earlier = await store.listBerthTransfers(invoice_id);
  const last = earlier.at(-1);
  if (
    last !== undefined &&
    (last.period_start_on !== period_start_on || last.period_end_on !== period_end_on)
  ) {
    throw new BerthTransferConflict("The period differs from the earlier transfer's.", {
      period_start_on: last.period_start_on,
      period_end_on: last.period_end_on,
    });
  }
  if (last !== undefined && effective_on <= last.effective_on) {
    throw new BerthTransferConflict("A transfer must be later than the one before it.", {
      last_effective_on: last.effective_on,
    });
  }
  const from_berth_id = last?.to_berth_id ?? invoice.berth_id;
  if (from_berth_id === to_berth_id) {
    throw new BerthTransferConflict("The booking is already on that berth.", {
      berth_id: to_berth_id,
    });
  }

  const berth_transfer: BerthTransferRow = {
    id: newId("trf"),
    invoice_id,
    from_berth_id,
    ...input,
    actor_id: actor.actor_id,
    created_at: now(),
  };
  await store.insertBerthTransfer(berth_transfer);
  logger.info("transferred berth", {
    event: "berth_transferred",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    from_berth_id,
    to_berth_id,
    effective_on,
  });
  return { berth_transfer, berth_charges: berthCharges(invoice, [...earlier, berth_transfer]) };
}
