import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";
import { refundPayment, type RefundPayment } from "./refunds.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const invoiceInput = {
  marina_id: "mar_221",
  berth_id: "brt_19",
  amount_minor: 4500,
  currency: "USD",
};

let logged: string[] = [];

beforeEach(() => {
  logged = [];
  setClock(() => "2026-03-02T11:04:00Z");
  setLogSink((line) => logged.push(line));
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

async function paid() {
  const deps = memoryDeps();
  const invoice = await issueInvoice(invoiceInput, actor, deps.store);
  const payment = await recordPayment(
    { invoice_id: invoice.id, amount_minor: 4500, currency: "USD" },
    actor,
    deps.store,
  );
  const input: RefundPayment = {
    invoice_id: invoice.id,
    reverses_entry_id: payment.ledger_entry_id,
    amount_minor: 1000,
    currency: "USD",
    reason: "left a week early",
  };
  return { ...deps, invoice, payment, input };
}

describe("refundPayment", () => {
  it("appends a positive refund entry that names the payment", async () => {
    const { store, state, input } = await paid();
    const before = structuredClone(state.entries);
    const refund = await refundPayment(input, actor, store);

    expect(state.entries.slice(0, -1)).toEqual(before);
    expect(state.entries.at(-1)).toEqual({
      id: refund.ledger_entry_id,
      invoice_id: input.invoice_id,
      kind: "refund",
      amount_minor: 1000,
      currency: "USD",
      actor_id: "usr_1",
      reason: "left a week early",
      reverses_entry_id: input.reverses_entry_id,
      created_at: "2026-03-02T11:04:00Z",
    });
    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(1000);
  });

  it("logs the refund with the required fields", async () => {
    const { store, input } = await paid();
    await refundPayment(input, actor, store);

    expect(JSON.parse(logged.at(-1) ?? "{}")).toMatchObject({
      event: "payment_refunded",
      request_id: "req_1",
      actor_id: "usr_1",
      amount_minor: 1000,
    });
  });

  it("allows refunds up to the payment and no further", async () => {
    const { store, state, input } = await paid();
    await refundPayment(input, actor, store);
    await refundPayment({ ...input, amount_minor: 3500 }, actor, store);
    const count = state.entries.length;

    await expect(
      refundPayment({ ...input, amount_minor: 1 }, actor, store),
    ).rejects.toMatchObject({
      code: "refund_exceeds_payment",
      status: 409,
      details: { refundable_minor: 0 },
    });
    expect(state.entries).toHaveLength(count);
  });

  it("counts every row naming the payment, whatever its kind", async () => {
    const { store, state, input } = await paid();
    const payment = state.entries.at(-1)!;
    await store.appendLedgerEntry({
      ...payment,
      id: "led_bounce",
      kind: "adjustment",
      amount_minor: 4000,
      reason: "cheque bounced",
      reverses_entry_id: payment.id,
    });

    await expect(refundPayment(input, actor, store)).rejects.toMatchObject({
      details: { refundable_minor: 500 },
    });
  });

  it("locks the payment before working out what is left", async () => {
    const { store, input } = await paid();
    const calls: string[] = [];
    await refundPayment(input, actor, {
      ...store,
      lockLedgerEntry: async (id) => {
        calls.push(`lock ${id}`);
      },
      sumReversalsMinor: async (id) => {
        calls.push(`sum ${id}`);
        return 0;
      },
    });

    expect(calls).toEqual([`lock ${input.reverses_entry_id}`, `sum ${input.reverses_entry_id}`]);
  });

  it("lets the refunded amount be paid again", async () => {
    const { store, input } = await paid();
    await refundPayment(input, actor, store);
    await recordPayment(
      { invoice_id: input.invoice_id, amount_minor: 1000, currency: "USD" },
      actor,
      store,
    );

    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(0);
  });

  it("refuses to refund an entry that is not a payment", async () => {
    const { store, state, input } = await paid();
    const charge = state.entries[0]!;

    await expect(
      refundPayment({ ...input, reverses_entry_id: charge.id }, actor, store),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("does not find a payment recorded on another invoice", async () => {
    const { store, input } = await paid();
    const other = await issueInvoice(invoiceInput, actor, store);

    await expect(
      refundPayment({ ...input, invoice_id: other.id }, actor, store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("hides another marina's invoice", async () => {
    const { store, input } = await paid();

    await expect(
      refundPayment(input, { ...actor, marina_ids: ["mar_999"] }, store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects the wrong currency, a bad amount or a blank reason without writing", async () => {
    const { store, state, input } = await paid();
    const count = state.entries.length;

    await expect(
      refundPayment({ ...input, currency: "GBP" }, actor, store),
    ).rejects.toMatchObject({ code: "currency_mismatch" });
    for (const amount_minor of [0, -100, 10.5]) {
      await expect(
        refundPayment({ ...input, amount_minor }, actor, store),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(refundPayment({ ...input, reason: "  " }, actor, store)).rejects.toMatchObject({
      status: 400,
    });
    expect(state.entries).toHaveLength(count);
  });
});
