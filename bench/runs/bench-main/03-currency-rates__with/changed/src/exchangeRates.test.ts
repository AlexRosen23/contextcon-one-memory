import { beforeEach, describe, expect, it } from "vitest";
import { convertInvoiceTotal } from "./exchangeRates.js";
import { memoryDeps } from "./memoryStore.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };

describe("convertInvoiceTotal", () => {
  let store: ReturnType<typeof memoryDeps>["store"];

  beforeEach(async () => {
    store = memoryDeps().store;
    await store.insertInvoice({
      id: "inv_1",
      marina_id: "mar_221",
      berth_id: "brt_19",
      amount_minor: 4500,
      currency: "USD",
      created_at: "2026-03-02T11:04:00Z",
      voided_at: null,
    });
    for (const [rate_on, rate_e8] of [
      ["2026-03-02", 79_000_000],
      ["2026-03-03", 80_000_000],
    ] as const) {
      await store.saveExchangeRate({
        base_currency: "USD",
        quote_currency: "GBP",
        rate_on,
        rate_e8,
        created_at: "2026-03-02T11:04:00Z",
      });
    }
  });

  const convert = (currency: string, rate_on: string) =>
    convertInvoiceTotal("inv_1", currency, rate_on, actor, store);

  it("uses the rate for the requested day", async () => {
    expect(await convert("GBP", "2026-03-02")).toEqual({ amount_minor: 3555, currency: "GBP" });
    expect(await convert("GBP", "2026-03-03")).toEqual({ amount_minor: 3600, currency: "GBP" });
  });

  it("returns the total unchanged when the currency already matches", async () => {
    expect(await convert("USD", "2026-03-09")).toEqual({ amount_minor: 4500, currency: "USD" });
  });

  it("does not fall back to another day", async () => {
    await expect(convert("GBP", "2026-03-04")).rejects.toMatchObject({
      code: "exchange_rate_not_found",
      status: 422,
    });
  });

  it("rejects a malformed or impossible day", async () => {
    await expect(convert("GBP", "2026-02-30")).rejects.toMatchObject({ status: 400 });
    await expect(convert("GBP", "02/03/2026")).rejects.toMatchObject({ status: 400 });
  });

  it("hides an invoice from another marina", async () => {
    const stranger = { ...actor, marina_ids: ["mar_999"] };
    await expect(
      convertInvoiceTotal("inv_1", "GBP", "2026-03-02", stranger, store),
    ).rejects.toMatchObject({ status: 404 });
  });
});
