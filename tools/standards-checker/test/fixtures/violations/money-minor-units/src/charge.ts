// EXPECT money-minor-units: 4
export interface Charge {
  amount: number;
  currency: string;
}
export type Invoice = { id: string; lines: { unit_price: string }[] };
export const late = { fee: 2.5, currency: "USD" };
let balance_due = 10.0;
