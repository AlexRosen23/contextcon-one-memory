import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { convertInvoiceTotal, recordExchangeRate } from "./exchangeRates.js";
import { issueInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const input = { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" };
const rate = {
  base_currency: "USD",
  quote_currency: "GBP",
  rate_date: "2026-03-02",
  rate: "0.79",
};

beforeEach(() => {
  setClock(() => "2026-03-02T11:04:00Z");
  setLogSink(() => {});
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

async function setup(currency = "USD") {
  const { store } = memoryDeps();
  const { id } = await issueInvoice({ ...input, currency }, actor, store);
  return { store, id };
}

describe("convertInvoiceTotal", () => {
  it("uses the rate for the requested day", async () => {
    const { store, id } = await setup();
    await recordExchangeRate(rate, store);
    await recordExchangeRate({ ...rate, rate_date: "2026-03-03", rate: "0.8" }, store);

    await expect(convertInvoiceTotal(id, "GBP", "2026-03-02", actor, store)).resolves.toEqual({
      amount_minor: 3555,
      currency: "GBP",
    });
    await expect(
      convertInvoiceTotal(id, "GBP", "2026-03-03", actor, store),
    ).resolves.toMatchObject({ amount_minor: 3600 });
  });

  it("needs no rate when the invoice is already in the target currency", async () => {
    const { store, id } = await setup("GBP");
    await expect(convertInvoiceTotal(id, "GBP", "2026-03-02", actor, store)).resolves.toEqual({
      amount_minor: 4500,
      currency: "GBP",
    });
  });

  it("does not borrow another day's rate or invert the opposite pair", async () => {
    const { store, id } = await setup();
    await recordExchangeRate(rate, store);
    await recordExchangeRate(
      { ...rate, base_currency: "GBP", quote_currency: "USD", rate_date: "2026-03-03" },
      store,
    );

    await expect(
      convertInvoiceTotal(id, "GBP", "2026-03-03", actor, store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("hides an invoice the actor cannot see", async () => {
    const { store, id } = await setup();
    await expect(
      convertInvoiceTotal(id, "GBP", "2026-03-02", { ...actor, marina_ids: [] }, store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects an unsupported currency or an impossible day", async () => {
    const { store, id } = await setup();
    await expect(
      convertInvoiceTotal(id, "XXX", "2026-03-02", actor, store),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      convertInvoiceTotal(id, "GBP", "2026-02-30", actor, store),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("recordExchangeRate", () => {
  it("rejects bad rates, pairs and days", async () => {
    const { store } = memoryDeps();
    for (const bad of [
      { rate: "0" },
      { rate: "-1" },
      { rate: "1e3" },
      { rate: "0.12345678901" },
      { quote_currency: "USD" },
      { base_currency: "usd" },
      { rate_date: "2026-13-01" },
    ]) {
      await expect(recordExchangeRate({ ...rate, ...bad }, store)).rejects.toMatchObject({
        status: 400,
      });
    }
  });
});
