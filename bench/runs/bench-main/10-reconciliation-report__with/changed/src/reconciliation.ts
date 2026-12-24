/**
 * The monthly figures finance checks against the bank, derived from the ledger (ADR-0006).
 * For each currency: opening + billed - received + adjusted = closing.
 */
import { assertNever, InvalidRequest, invariant, NotFound } from "./errors.js";
import type { Actor, LedgerSum, Store } from "./store.js";

export interface ReportMonth {
  month: string;
  /** Inclusive. */
  period_start_at: string;
  /** Exclusive. */
  period_end_at: string;
}

export interface CurrencyReconciliation {
  currency: string;
  opening_balance_minor: number;
  /** Charges in the month, including those on invoices later voided. */
  billed_minor: number;
  /** Payments recorded in the month. */
  received_minor: number;
  /** Signed. Voids and corrections: they change what is owed, not what was billed or paid. */
  adjusted_minor: number;
  closing_balance_minor: number;
}

export interface Reconciliation extends ReportMonth {
  marina_id: string;
  currencies: CurrencyReconciliation[];
}

/** Parses `YYYY-MM` into a UTC month. Marinas carry no time zone, so UTC is the only choice. */
export function parseReportMonth(value: unknown): ReportMonth {
  const match = typeof value === "string" ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value) : null;
  if (match === null) {
    throw new InvalidRequest("month must be YYYY-MM.", { field: "month" });
  }
  const year = Number(match[1]);
  const number = Number(match[2]);
  const next_year = number === 12 ? year + 1 : year;
  const next_number = number === 12 ? 1 : number + 1;
  const startOf = (y: number, m: number): string =>
    `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01T00:00:00Z`;
  return {
    month: match[0],
    period_start_at: startOf(year, number),
    period_end_at: startOf(next_year, next_number),
  };
}

function add(left_minor: number, right_minor: number): number {
  const sum_minor = left_minor + right_minor;
  invariant(Number.isSafeInteger(sum_minor), "money sum must be a safe integer");
  return sum_minor;
}

function accumulate(row: CurrencyReconciliation, sum: LedgerSum): void {
  row.closing_balance_minor = add(row.closing_balance_minor, sum.amount_minor);
  if (sum.is_opening) {
    row.opening_balance_minor = add(row.opening_balance_minor, sum.amount_minor);
    return;
  }
  // Exhaustive on purpose: a new ledger kind must say here which figure it belongs to.
  switch (sum.kind) {
    case "charge":
      row.billed_minor = add(row.billed_minor, sum.amount_minor);
      return;
    case "payment":
      // Payments are negative in the ledger.
      row.received_minor = add(row.received_minor, -sum.amount_minor);
      return;
    case "adjustment":
      row.adjusted_minor = add(row.adjusted_minor, sum.amount_minor);
      return;
    default:
      assertNever(sum.kind);
  }
}

export async function reconcileMonth(
  marina_id: string,
  period: ReportMonth,
  actor: Actor,
  store: Store,
): Promise<Reconciliation> {
  if (!actor.marina_ids.includes(marina_id)) {
    throw new NotFound("No such marina.", { marina_id });
  }
  const sums = await store.sumMarinaLedger(
    marina_id,
    period.period_start_at,
    period.period_end_at,
  );

  const rows = new Map<string, CurrencyReconciliation>();
  for (const sum of sums) {
    const row = rows.get(sum.currency) ?? {
      currency: sum.currency,
      opening_balance_minor: 0,
      billed_minor: 0,
      received_minor: 0,
      adjusted_minor: 0,
      closing_balance_minor: 0,
    };
    rows.set(sum.currency, row);
    accumulate(row, sum);
  }

  const currencies = [...rows.values()]
    // Drop a currency that was settled before the month and has not moved since.
    .filter(
      (row) =>
        row.opening_balance_minor !== 0 ||
        sums.some((sum) => sum.currency === row.currency && !sum.is_opening),
    )
    .sort((a, b) => a.currency.localeCompare(b.currency));
  return { marina_id, ...period, currencies };
}
