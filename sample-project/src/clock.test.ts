import { afterEach, describe, expect, it } from "vitest";
import { now, resetClock, setClock, toUtcIso } from "./clock.js";

describe("now", () => {
  afterEach(() => resetClock());

  it("returns UTC ISO-8601 with a Z", () => {
    expect(now()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it("can be replaced and restored", () => {
    setClock(() => "2026-03-02T11:04:00Z");
    expect(now()).toBe("2026-03-02T11:04:00Z");
    resetClock();
    expect(now()).not.toBe("2026-03-02T11:04:00Z");
  });
});

describe("toUtcIso", () => {
  it("normalises an offset to Z", () => {
    expect(toUtcIso("2026-03-02 11:04:00+00")).toBe("2026-03-02T11:04:00Z");
    expect(toUtcIso("2026-03-02 06:04:00.123456-05")).toBe("2026-03-02T11:04:00Z");
  });
});
