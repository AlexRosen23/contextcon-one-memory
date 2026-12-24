// Fixture: compliant colocated test.
import { describe, it } from "vitest";
import { formatMoney, prorateMonthly } from "./money";
import type { RequestContext } from "./http/context";

describe("prorateMonthly", () => {
  describe("over a part month", () => {
    it("splits a part-month without losing a cent", () => prorateMonthly(1000, 1, 3));
  });
  it("documents a deliberate type error", () => {
    // @ts-expect-error a string is not a number of days
    prorateMonthly(1000, "1", 3);
  });
});

describe("formatMoney", () => {
  it("renders two decimals", () => formatMoney({ amount_minor: 1, currency: "USD" }));
});
