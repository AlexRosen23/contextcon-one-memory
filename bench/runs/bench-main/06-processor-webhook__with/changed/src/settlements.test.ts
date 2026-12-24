import { describe, expect, it } from "vitest";
import { parseCardSettlement, unreadFields } from "./settlements.js";

const valid = {
  settlement_id: "stl_1",
  invoice_id: "inv_8812",
  amount_minor: 4500,
  currency: "USD",
};

describe("parseCardSettlement", () => {
  it("drops fields it does not read", () => {
    expect(parseCardSettlement({ ...valid, fee: "0.30" })).toEqual(valid);
  });

  it.each([
    ["settlement_id", 1],
    ["settlement_id", ""],
    ["settlement_id", undefined],
    ["invoice_id", 8812],
    ["amount_minor", "4500"],
    ["amount_minor", 45.5],
    ["amount_minor", -4500],
    ["amount_minor", { value: 4500 }],
    ["currency", 840],
    ["currency", "usd"],
  ])("rejects a changed or missing %s (%j)", (field, value) => {
    expect(() => parseCardSettlement({ ...valid, [field]: value })).toThrow(
      expect.objectContaining({ code: "invalid_request", details: { field } }),
    );
  });

  it.each([null, [], "text"])("rejects a body that is not an object (%j)", (body) => {
    expect(() => parseCardSettlement(body)).toThrow("JSON object");
  });
});

describe("unreadFields", () => {
  it("names the extra fields", () => {
    expect(unreadFields({ ...valid, fee: 30 })).toEqual(["fee"]);
  });
});
