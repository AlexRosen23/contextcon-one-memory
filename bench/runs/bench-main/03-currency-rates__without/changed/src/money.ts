import { CurrencyMismatch, InvalidRequest, invariant } from "./errors.js";

export interface Money {
  amount_minor: number;
  currency: string;
}

const CURRENCIES: Record<string, { exponent: number; symbol: string }> = {
  USD: { exponent: 2, symbol: "$" },
  GBP: { exponent: 2, symbol: "£" },
  EUR: { exponent: 2, symbol: "€" },
  CAD: { exponent: 2, symbol: "CA$" },
  JPY: { exponent: 0, symbol: "¥" },
  KWD: { exponent: 3, symbol: "KWD " },
};

export function isSupportedCurrency(code: string): boolean {
  return Object.hasOwn(CURRENCIES, code);
}

export function addMoney(left: Money, right: Money): Money {
  if (left.currency !== right.currency) {
    throw new CurrencyMismatch(`Cannot add ${right.currency} to ${left.currency}.`, {
      expected_currency: left.currency,
      actual_currency: right.currency,
    });
  }
  const sum_minor = left.amount_minor + right.amount_minor;
  invariant(Number.isSafeInteger(sum_minor), "money sum must be a safe integer");
  return { amount_minor: sum_minor, currency: left.currency };
}

/**
 * Splits one month's charge in proportion to the days in each part, using the largest
 * remainder method. The parts always sum to the whole.
 */
export function prorateMonthly(monthly: Money, partDays: readonly number[]): Money[] {
  if (!Number.isSafeInteger(monthly.amount_minor) || monthly.amount_minor < 0) {
    throw new InvalidRequest("amount_minor must be a non-negative integer.");
  }
  const daySum = partDays.reduce((sum, days) => sum + days, 0);
  if (daySum <= 0 || partDays.some((days) => !Number.isInteger(days) || days < 0)) {
    throw new InvalidRequest("Part days must be non-negative integers with a positive sum.");
  }

  const shares = partDays.map((days, index) => {
    const scaled = monthly.amount_minor * days;
    invariant(Number.isSafeInteger(scaled), "proration must stay within safe integers");
    const remainder = scaled % daySum;
    return { index, remainder, base_minor: (scaled - remainder) / daySum };
  });

  const leftover = shares.reduce((rest, share) => rest - share.base_minor, monthly.amount_minor);
  // Ties go to the earlier part, so the result is deterministic.
  const favoured = new Set(
    [...shares]
      .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
      .slice(0, leftover)
      .map((share) => share.index),
  );

  return shares.map((share) => ({
    amount_minor: share.base_minor + (favoured.has(share.index) ? 1 : 0),
    currency: monthly.currency,
  }));
}

const RATE = /^(\d{1,10})(?:\.(\d{1,10}))?$/;

/** A positive decimal that fits the `numeric(20, 10)` rate column. */
export function isRate(value: string): boolean {
  return RATE.test(value) && /[1-9]/.test(value);
}

/**
 * Converts using `rate` units of `target` per one unit of the source currency. Rounds once, to
 * the target's minor unit, with halves going away from zero. Uses integer maths only.
 */
export function convertMoney(money: Money, target: string, rate: string): Money {
  const from = CURRENCIES[money.currency];
  const to = CURRENCIES[target];
  if (from === undefined || to === undefined) {
    throw new InvalidRequest("Both currencies must be supported.");
  }
  invariant(Number.isSafeInteger(money.amount_minor), "amount must be a safe integer");
  invariant(isRate(rate), `bad exchange rate ${rate}`);
  const [, whole = "", fraction = ""] = RATE.exec(rate) ?? [];

  const amount = BigInt(money.amount_minor);
  const numerator =
    (amount < 0n ? -amount : amount) * BigInt(whole + fraction) * 10n ** BigInt(to.exponent);
  const denominator = 10n ** BigInt(fraction.length + from.exponent);
  const rounded = Number((numerator * 2n + denominator) / (denominator * 2n));
  invariant(Number.isSafeInteger(rounded), "converted amount must be a safe integer");

  // `0 -` rather than unary minus, so a zero result is never -0.
  return { amount_minor: amount < 0n ? 0 - rounded : rounded, currency: target };
}

/** The one place an amount becomes human-readable. Uses integer and string maths only. */
export function formatMoney(money: Money): string {
  const currency = CURRENCIES[money.currency];
  if (currency === undefined) {
    throw new InvalidRequest(`Unsupported currency ${money.currency}.`);
  }
  const { exponent, symbol } = currency;
  const digits = String(Math.abs(money.amount_minor)).padStart(exponent + 1, "0");
  const whole = digits.slice(0, digits.length - exponent);
  const fraction = exponent === 0 ? "" : `.${digits.slice(-exponent)}`;
  const sign = money.amount_minor < 0 ? "-" : "";
  return `${sign}${symbol}${whole}${fraction}`;
}
