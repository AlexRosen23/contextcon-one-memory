import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";
import { reconcileMonth } from "./reconciliation.js";
import type { Store } from "./store.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221", "mar_300"] };
const march = { marina_id: "mar_221", month: "2026-03" };

beforeEach(() => setLogSink(() => {}));
afterEach(() => {
  resetClock();
  resetLogSink();
});

function at(instant: string): void {
  setClock(() => instant);
}

async function bill(store: Store, amount_minor: number, currency = "USD", marina_id = "mar_221") {
  return issueInvoice({ marina_id, berth_id: "brt_19", amount_minor, currency }, actor, store);
}

async function pay(store: Store, invoice_id: string, amount_minor: number, currency = "USD") {
  await recordPayment({ invoice_id, amount_minor, currency }, actor, store);
}

describe("reconcileMonth", () => {
  it("totals the month and carries the earlier balance into the closing balance", async () => {
    const { store } = memoryDeps();
    at("2026-02-10T09:00:00Z");
    const february = await bill(store, 1000);
    at("2026-03-05T09:00:00Z");
    const invoice = await bill(store, 4500);
    await pay(store, february.id, 1000);
    await pay(store, invoice.id, 2000);

    expect(await reconcileMonth(march, actor, store)).toEqual({
      marina_id: "mar_221",
      month: "2026-03",
      currencies: [
        {
          currency: "USD",
          opening_balance_minor: 1000,
          billed_minor: 4500,
          received_minor: 3000,
          adjustments_minor: 0,
          closing_balance_minor: 2500,
        },
      ],
    });
  });

  it("keeps each currency separate, in code order", async () => {
    const { store } = memoryDeps();
    at("2026-03-05T09:00:00Z");
    const usd = await bill(store, 4500);
    await bill(store, 700, "EUR");
    await pay(store, usd.id, 500);

    const { currencies } = await reconcileMonth(march, actor, store);
    expect(currencies).toMatchObject([
      { currency: "EUR", billed_minor: 700, received_minor: 0, closing_balance_minor: 700 },
      { currency: "USD", billed_minor: 4500, received_minor: 500, closing_balance_minor: 4000 },
    ]);
  });

  it("uses UTC month boundaries and ignores later entries", async () => {
    const { store } = memoryDeps();
    at("2026-02-28T23:59:59Z");
    await bill(store, 1);
    at("2026-03-01T00:00:00Z");
    await bill(store, 20);
    at("2026-03-31T23:59:59Z");
    await bill(store, 300);
    at("2026-04-01T00:00:00Z");
    await bill(store, 4000);

    const { currencies } = await reconcileMonth(march, actor, store);
    expect(currencies).toMatchObject([
      { opening_balance_minor: 1, billed_minor: 320, closing_balance_minor: 321 },
    ]);
  });

  it("rolls December over into the next year", async () => {
    const { store } = memoryDeps();
    at("2026-12-31T23:59:59Z");
    await bill(store, 20);
    at("2027-01-01T00:00:00Z");
    await bill(store, 300);

    const december = await reconcileMonth({ ...march, month: "2026-12" }, actor, store);
    expect(december.currencies).toMatchObject([{ billed_minor: 20, closing_balance_minor: 20 }]);
  });

  it("shows a void as an adjustment in the month it happened", async () => {
    const { store } = memoryDeps();
    at("2026-02-10T09:00:00Z");
    const { id } = await bill(store, 4500);
    at("2026-03-05T09:00:00Z");
    await voidInvoice(id, actor, store);

    const february = await reconcileMonth({ ...march, month: "2026-02" }, actor, store);
    expect(february.currencies).toMatchObject([{ billed_minor: 4500, closing_balance_minor: 4500 }]);
    expect((await reconcileMonth(march, actor, store)).currencies).toMatchObject([
      {
        opening_balance_minor: 4500,
        billed_minor: 0,
        received_minor: 0,
        adjustments_minor: -4500,
        closing_balance_minor: 0,
      },
    ]);
  });

  it("leaves out other marinas and currencies with nothing to report", async () => {
    const { store } = memoryDeps();
    at("2026-02-10T09:00:00Z");
    const settled = await bill(store, 900, "GBP");
    await pay(store, settled.id, 900, "GBP");
    at("2026-03-05T09:00:00Z");
    await bill(store, 4500, "USD", "mar_300");

    expect((await reconcileMonth(march, actor, store)).currencies).toEqual([]);
  });

  it("hides a marina the actor cannot see", async () => {
    const { store } = memoryDeps();
    await expect(
      reconcileMonth({ ...march, marina_id: "mar_999" }, actor, store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it.each(["2026-13", "2026-00", "2026-3", "2026-03-01", "", "9999-12"])(
    "rejects the month %j",
    async (month) => {
      const { store } = memoryDeps();
      await expect(reconcileMonth({ ...march, month }, actor, store)).rejects.toMatchObject({
        status: 400,
      });
    },
  );
});
