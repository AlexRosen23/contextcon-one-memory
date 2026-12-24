/**
 * Moves a booking between berths part-way through its billing period, which is the calendar
 * month containing the move. The invoice and ledger stay as issued (ADR-0006): the move is
 * appended, and each berth's share of the charge is derived from the moves.
 */
import { now } from "./clock.js";
import type { BerthTransferRow, InvoiceRow } from "./db/pool.js";
import { InvalidRequest, NotFound } from "./errors.js";
import { isId, newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { prorateMonthly } from "./money.js";
import { parseObject } from "./parse.js";
import type { Actor, Store } from "./store.js";

export interface TransferBerth {
  invoice_id: string;
  to_berth_id: string;
  /** `YYYY-MM-DD`. The first day spent in the new berth. */
  effective_on: string;
}

export interface BerthCharge {
  berth_id: string;
  from_on: string;
  to_on: string;
  days: number;
  amount_minor: number;
  currency: string;
}

const monthOf = (date: string): string => date.slice(0, 7);
const dayOf = (date: string): number => Number(date.slice(8));
const dateIn = (month: string, day: number): string => `${month}-${String(day).padStart(2, "0")}`;

function daysInMonth(month: string): number {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value)) return false;
  return dayOf(value) >= 1 && dayOf(value) <= daysInMonth(monthOf(value));
}

export function parseTransferBerth(invoice_id: string, body: unknown): TransferBerth {
  const { to_berth_id, effective_on } = parseObject(body, ["to_berth_id", "effective_on"]);
  if (!isId("brt", to_berth_id)) {
    throw new InvalidRequest("to_berth_id must be a prefixed id.", { field: "to_berth_id" });
  }
  if (!isCalendarDate(effective_on)) {
    throw new InvalidRequest("effective_on must be a YYYY-MM-DD date.", { field: "effective_on" });
  }
  return { invoice_id, to_berth_id, effective_on };
}

/**
 * Each berth's share of the invoice, in date order; the shares always sum to the invoiced
 * amount. `transfers` must be in date order. With none, no billing month is known, so the
 * result is empty.
 */
export function berthCharges(
  invoice: InvoiceRow,
  transfers: readonly BerthTransferRow[],
): BerthCharge[] {
  const [first] = transfers;
  if (first === undefined) return [];
  const month = monthOf(first.effective_on);
  const starts = [1, ...transfers.map((transfer) => dayOf(transfer.effective_on))];
  const end = daysInMonth(month) + 1;
  const parts = [first.from_berth_id, ...transfers.map((transfer) => transfer.to_berth_id)].map(
    (berth_id, index) => {
      const start = starts[index]!;
      return { berth_id, start, days: (starts[index + 1] ?? end) - start };
    },
  );
  const shares = prorateMonthly(
    { amount_minor: invoice.amount_minor, currency: invoice.currency },
    parts.map((part) => part.days),
  );
  return parts
    .map(({ berth_id, start, days }, index) => ({
      berth_id,
      from_on: dateIn(month, start),
      to_on: dateIn(month, start + days - 1),
      days,
      ...shares[index]!,
    }))
    .filter((charge) => charge.days > 0);
}

export async function transferBerth(
  input: TransferBerth,
  actor: Actor,
  store: Store,
): Promise<BerthTransferRow> {
  const { invoice_id, to_berth_id, effective_on } = input;
  // Lock before reading, so two moves or a move and a void cannot both act on stale rows.
  await store.lockInvoice(invoice_id);
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be transferred.", { invoice_id });
  }
  if ((await store.findBerthMarina(to_berth_id)) !== invoice.marina_id) {
    throw new NotFound("No such berth.", { berth_id: to_berth_id });
  }
  const last = (await store.listBerthTransfers(invoice_id)).at(-1);
  const from_berth_id = last?.to_berth_id ?? invoice.berth_id;
  if (to_berth_id === from_berth_id) {
    throw new InvalidRequest("The booking is already in that berth.", { invoice_id });
  }
  if (last !== undefined) {
    if (monthOf(effective_on) !== monthOf(last.effective_on)) {
      throw new InvalidRequest("effective_on must be in the invoice's billing month.", {
        invoice_id,
        billing_month: monthOf(last.effective_on),
      });
    }
    if (effective_on <= last.effective_on) {
      throw new InvalidRequest("effective_on must be later than the previous transfer.", {
        invoice_id,
        previous_effective_on: last.effective_on,
      });
    }
  }

  const transfer: BerthTransferRow = {
    id: newId("btr"),
    invoice_id,
    from_berth_id,
    to_berth_id,
    effective_on,
    actor_id: actor.actor_id,
    created_at: now(),
  };
  await store.insertBerthTransfer(transfer);
  logger.info("transferred berth", {
    event: "berth_transferred",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    from_berth_id,
    to_berth_id,
    effective_on,
  });
  return transfer;
}
