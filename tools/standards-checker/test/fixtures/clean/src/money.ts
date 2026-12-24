// Fixture: compliant. Nothing here may be reported, including this: any, console.log(x),
// throw new Error("x"), new Date(), res.json().
export interface Charge {
  amount_minor: number; // 1250 === $12.50
  currency: string;
}

export type ChargeList = { charges: Charge[]; total_minor: number; next_cursor: string | null };

export function prorateMonthly(total_minor: number, days: number, days_in_month: number): number {
  return Math.floor((total_minor * days) / days_in_month);
}

export const formatMoney = (charge: Charge): string => `${(charge.amount_minor / 100).toFixed(2)} ${charge.currency}`;
