import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { parseRecordPayment, recordPayment, reverseBouncedCheque } from "./payments.js";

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

describe("reverseBouncedCheque", () => {
  it("undoes only the selected payment in full and preserves the original entries", async () => {
    const { store, state, input } = await issued();
    const cheque = await recordPayment({ ...input, amount_minor: 1500 }, actor, store);
    await recordPayment({ ...input, amount_minor: 3000 }, actor, store);
    const original = structuredClone(state.entries);
    const reversal = await reverseBouncedCheque(
      cheque.ledger_entry_id, { ...actor, actor_id: "usr_2" }, store,
    );

    expect(reversal).toMatchObject({
      id: expect.stringMatching(/^led_/),
      invoice_id: input.invoice_id,
      kind: "adjustment",
      amount_minor: 1500,
      currency: "USD",
      actor_id: "usr_2",
      reason: "bounced cheque",
      reverses_entry_id: cheque.ledger_entry_id,
    });
    expect(state.entries).toEqual([...original, reversal]);
    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(1500);
  });

  it("restores the balance only once even for competing reversals", async () => {
    const { store, input } = await issued();
    const payment = await recordPayment(input, actor, store);
    const reverse = () => reverseBouncedCheque(payment.ledger_entry_id, actor, store);
    const results = await Promise.allSettled([reverse(), reverse()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results).toContainEqual(expect.objectContaining({
      status: "rejected",
      reason: expect.objectContaining({ code: "payment_already_reversed", status: 409 }),
    }));
    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(4500);
  });

  it("rejects unknown entries, charges and invisible payments without writing", async () => {
    const { store, input, state } = await issued();
    const payment = await recordPayment(input, actor, store);
    for (const id of ["led_missing", state.entries[0]!.id]) {
      await expect(reverseBouncedCheque(id, actor, store)).rejects.toMatchObject({ status: 404 });
    }
    await expect(reverseBouncedCheque(
      payment.ledger_entry_id, { ...actor, marina_ids: [] }, store,
    )).rejects.toMatchObject({ status: 404 });
    expect(state.entries).toHaveLength(2);
  });
});
