import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { parseRecordPayment, recordPayment } from "./payments.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };

beforeEach(() => setLogSink(() => {}));
afterEach(() => resetLogSink());

async function issued() {
  const deps = memoryDeps();
  const invoice = await issueInvoice(
    { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
    actor,
    deps.store,
  );
  const input = { invoice_id: invoice.id, amount_minor: 4500, currency: "USD" };
  return { ...deps, invoice, input };
}

describe("recordPayment", () => {
  it("appends a negative payment entry", async () => {
    const { store, state, input } = await issued();
    const payment = await recordPayment(input, actor, store);

    expect(payment.id).toMatch(/^pay_/);
    expect(state.entries.at(-1)).toMatchObject({ kind: "payment", amount_minor: -4500 });
    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(0);
  });

  it("rejects a second payment on a paid invoice", async () => {
    const { store, input } = await issued();
    await recordPayment(input, actor, store);

    await expect(recordPayment(input, actor, store)).rejects.toMatchObject({
      code: "invoice_already_paid",
    });
  });

  it("rejects the wrong currency without writing", async () => {
    const { store, state, input } = await issued();

    await expect(
      recordPayment({ ...input, currency: "GBP" }, actor, store),
    ).rejects.toMatchObject({ code: "currency_mismatch", status: 422 });
    expect(state.entries).toHaveLength(1);
  });

  it("rejects an overpayment", async () => {
    const { store, input } = await issued();
    await expect(
      recordPayment({ ...input, amount_minor: 4501 }, actor, store),
    ).rejects.toMatchObject({ details: { owed_minor: 4500 } });
  });

  it("rejects payment of a void invoice", async () => {
    const { store, input } = await issued();
    await voidInvoice(input.invoice_id, actor, store);

    await expect(recordPayment(input, actor, store)).rejects.toMatchObject({ status: 400 });
  });

  it("hides another marina's invoice", async () => {
    const { store, input } = await issued();
    await expect(
      recordPayment(input, { ...actor, marina_ids: ["mar_999"] }, store),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("parseRecordPayment", () => {
  it("rejects a string amount", () => {
    expect(() =>
      parseRecordPayment({ invoice_id: "inv_1", amount_minor: "4500", currency: "USD" }),
    ).toThrow("positive integer");
  });
});
