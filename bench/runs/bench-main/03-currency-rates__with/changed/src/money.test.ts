import { describe, expect, it } from "vitest";
import { addMoney, formatMoney, isSupportedCurrency, prorateMonthly, convertMoney } from "./money.js";

const usd = (amount_minor: number) => ({ amount_minor, currency: "USD" });

describe("addMoney", () => {
  it("adds amounts in the same currency", () => {
    expect(addMoney(usd(1250), usd(-250))).toEqual(usd(1000));
  });

  it("rejects mixed currencies", () => {
    expect(() => addMoney(usd(1), { amount_minor: 1, currency: "GBP" })).toThrow("Cannot add");
  });
});

describe("prorateMonthly", () => {
  it("splits a part-month without losing a cent", () => {
    const parts = prorateMonthly(usd(10000), [10, 10, 11]);
    expect(parts.map((part) => part.amount_minor)).toEqual([3226, 3226, 3548]);
  });

  it("gives tied remainders to the earlier part", () => {
    expect(prorateMonthly(usd(100), [1, 1, 1]).map((p) => p.amount_minor)).toEqual([34, 33, 33]);
  });

  it("always sums to the whole", () => {
    for (let monthly = 0; monthly <= 500; monthly += 7) {
      for (let days = 1; days < 31; days += 1) {
        const parts = prorateMonthly(usd(monthly), [days, 31 - days]);
        expect(parts.reduce((sum, part) => sum + part.amount_minor, 0)).toBe(monthly);
      }
    }
  });

  it("rejects a negative amount", () => {
    expect(() => prorateMonthly(usd(-1), [1])).toThrow("non-negative");
  });

  it("rejects parts that cover no days", () => {
    expect(() => prorateMonthly(usd(100), [])).toThrow("Part days");
    expect(() => prorateMonthly(usd(100), [0, 0])).toThrow("Part days");
  });
});

describe("formatMoney", () => {
  it("respects each currency's minor digits", () => {
    expect(formatMoney(usd(1250))).toBe("$12.50");
    expect(formatMoney(usd(-5))).toBe("-$0.05");
    expect(formatMoney({ amount_minor: 500, currency: "JPY" })).toBe("¥500");
    expect(formatMoney({ amount_minor: 1234, currency: "KWD" })).toBe("KWD 1.234");
  });

  it("rejects an unsupported currency", () => {
    expect(() => formatMoney({ amount_minor: 1, currency: "XXX" })).toThrow("Unsupported");
  });
});

describe("isSupportedCurrency", () => {
  it("knows the billing currencies only", () => {
    expect(["USD", "GBP", "EUR", "CAD"].every(isSupportedCurrency)).toBe(true);
    expect(isSupportedCurrency("toString")).toBe(false);
  });
});

describe("convertMoney", () => {
  const usd = (amount_minor: number) => ({ amount_minor, currency: "USD" });

  it("applies the rate", () => {
    expect(convertMoney(usd(4500), "GBP", 79_000_000)).toEqual({
      amount_minor: 3555,
      currency: "GBP",
    });
  });

  it("rounds halves away from zero", () => {
    expect(convertMoney(usd(1), "GBP", 50_000_000).amount_minor).toBe(1);
    expect(convertMoney(usd(-1), "GBP", 50_000_000).amount_minor).toBe(-1);
    expect(convertMoney(usd(1), "GBP", 49_999_999).amount_minor).toBe(0);
  });

  it("allows for different minor-unit digits", () => {
    expect(convertMoney(usd(1000), "JPY", 15_000_000_000).amount_minor).toBe(1500);
    expect(convertMoney(usd(1000), "KWD", 30_000_000).amount_minor).toBe(3000);
  });

  it("stays exact when the intermediate product passes 2^53", () => {
    expect(convertMoney(usd(900_000_000_001), "GBP", 100_000_000).amount_minor).toBe(
      900_000_000_001,
    );
  });

  it("rejects an unsupported currency", () => {
    expect(() => convertMoney(usd(1), "XXX", 100_000_000)).toThrow("Cannot convert");
  });
});
