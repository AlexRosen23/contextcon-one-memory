import { describe, expect, it } from "vitest";
import { daysBetween, isDay, previousDay } from "./days.js";

describe("isDay", () => {
  it("accepts only real calendar days", () => {
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2026-12-31")).toBe(true);
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2026-04-31")).toBe(false);
    expect(isDay("2026-00-10")).toBe(false);
  });
});

describe("daysBetween", () => {
  it("counts across a month end", () => {
    expect(daysBetween("2026-03-30", "2026-04-02")).toBe(3);
  });
});

describe("previousDay", () => {
  it("borrows from the month and the year", () => {
    expect(previousDay("2026-03-11")).toBe("2026-03-10");
    expect(previousDay("2028-03-01")).toBe("2028-02-29");
    expect(previousDay("2027-01-01")).toBe("2026-12-31");
  });
});
