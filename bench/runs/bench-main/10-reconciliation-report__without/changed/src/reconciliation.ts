/** Month-end reconciliation of one marina's ledger against the bank. */
import { InvalidRequest, invariant, NotFound } from "./errors.js";
import type { Actor, Store } from "./store.js";

/**
 * opening + billed - received + adjustments = closing. Balances are what customers owe,
 * including earlier months.
 */
export interface CurrencyTotals {
  currency: string;
  opening_balance_minor: number;
  billed_minor: number;
  received_minor: number;
  /** Signed. Negative when voids or credits reduced what is owed. */
  adjustments_minor: number;
  closing_balance_minor: number;
}

export interface Reconciliation {
  marina_id: string;
  month: string;
  currencies: CurrencyTotals[];
}

/** The month as a half-open range of UTC instants. */
function monthRange(month: string): { from: string; to: string } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  const year = Number(match?.[1]);
  // 9999 is excluded: the month after its December has no four-digit year.
  if (match === null || year >= 9999) {
    throw new InvalidRequest("month must be in YYYY-MM form.", { field: "month" });
  }
  const next = Number(match[2]) % 12 + 1;
  const nextYear = next === 1 ? year + 1 : year;
  return {
    from: `${month}-01T00:00:00Z`,
    to: `${String(nextYear).padStart(4, "0")}-${String(next).padStart(2, "0")}-01T00:00:00Z`,
  };
}

function add(left: number, right: number): number {
  const sum = left + right;
  invariant(Number.isSafeInteger(sum), "money sum must be a safe integer");
  return sum;
}

export async function reconcileMonth(
  input: { marina_id: string; month: string },
  actor: Actor,
  store: Store,
): Promise<Reconciliation> {
  const { marina_id, month } = input;
  if (!actor.marina_ids.includes(marina_id)) {
    throw new NotFound("No such marina.", { marina_id });
  }
  const { from, to } = monthRange(month);

  const byCurrency = new Map<string, CurrencyTotals>();
  const active = new Set<string>();
  for (const row of await store.sumMarinaLedger(marina_id, from, to)) {
    const totals = byCurrency.get(row.currency) ?? {
      currency: row.currency,
      opening_balance_minor: 0,
      billed_minor: 0,
      received_minor: 0,
      adjustments_minor: 0,
      closing_balance_minor: 0,
    };
    byCurrency.set(row.currency, totals);
    totals.closing_balance_minor = add(totals.closing_balance_minor, row.total_minor);
    if (!row.in_period) {
      totals.opening_balance_minor = add(totals.opening_balance_minor, row.total_minor);
      continue;
    }
    active.add(row.currency);
    switch (row.kind) {
      case "charge":
        totals.billed_minor = add(totals.billed_minor, row.total_minor);
        break;
      case "payment":
        // Payments are negative in the ledger; received is reported as a positive figure.
        totals.received_minor = add(totals.received_minor, -row.total_minor);
        break;
      case "adjustment":
        totals.adjustments_minor = add(totals.adjustments_minor, row.total_minor);
        break;
    }
  }

  const currencies = [...byCurrency.values()]
    .filter((totals) => active.has(totals.currency) || totals.opening_balance_minor !== 0)
    .sort((a, b) => (a.currency < b.currency ? -1 : 1));
  return { marina_id, month, currencies };
}
