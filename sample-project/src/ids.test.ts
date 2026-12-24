import { describe, expect, it } from "vitest";
import { isId, newId } from "./ids.js";

describe("newId", () => {
  it("mints a prefixed opaque id", () => {
    const id = newId("inv");
    expect(id).toMatch(/^inv_[0-9a-f]{32}$/);
    expect(newId("inv")).not.toBe(id);
  });
});

describe("isId", () => {
  it("accepts an id with the expected prefix", () => {
    expect(isId("mar", "mar_221")).toBe(true);
    expect(isId("brt", "brt_19")).toBe(true);
  });

  it("rejects other prefixes and malformed values", () => {
    expect(isId("inv", "pay_01HQ")).toBe(false);
    expect(isId("inv", "inv_")).toBe(false);
    expect(isId("inv", "inv_1; drop")).toBe(false);
    expect(isId("led", 4417)).toBe(false);
  });
});
