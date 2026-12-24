// EXPECT domain-errors: 6
export class PaymentFailed extends Error {}

export function pay(n: number) {
  if (n === 1) throw new Error("no");
  if (n === 2) throw new TypeError("no");
  if (n === 3) throw new RangeError("no");
  if (n === 4) throw `no ${n}`;
  throw { code: "no" };
}
