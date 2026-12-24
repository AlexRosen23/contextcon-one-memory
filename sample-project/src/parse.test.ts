import { describe, expect, it } from "vitest";
import { parseObject, parsePositiveMinor } from "./parse.js";

describe("parseObject", () => {
  it("rejects a field that is not allowed", () => {
    expect(() => parseObject({ amont: 1 }, ["a"])).toThrow("does not accept");
  });

  it("rejects a body that is not an object", () => {
    expect(() => parseObject([], [])).toThrow("JSON object");
    expect(() => parseObject(null, [])).toThrow("JSON object");
  });
});

describe("parsePositiveMinor", () => {
  it("accepts a positive integer only", () => {
    expect(parsePositiveMinor(1250)).toBe(1250);
    for (const bad of [0, -1, 12.5, "4500", undefined]) {
      expect(() => parsePositiveMinor(bad)).toThrow("positive integer");
    }
  });
});
