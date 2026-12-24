import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reverseBouncedCheque } from "./bouncedCheques.js";
import { issueInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const bill = { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" };

beforeEach(() => setLogSink(() => {}));
afterEach(() => resetLogSink());

async function paid(amount_minor = 4500) {
  const { store, state } = memoryDeps();
  const { id: invoice_id } = await issueInvoice(bill, actor, store);
  const payment = await recordPayment({ invoice_id, amount_minor, currency: "USD" }, actor, store);
  const input = { invoice_id, payment_entry_id: payment.ledger_entry_id, reason: "Unpaid" };
  return { store, state, input };
}

describe("reverseBouncedCheque", () => {
  it.each([4500, 1200])("restores the entire %i payment without changing history", async (amount) => {
    const { store, state, input } = await paid(amount);
    const before = structuredClone(state.entries);
    const entry = await reverseBouncedCheque(input, actor, store);
    expect(state.entries).toEqual([...before, entry]);
    expect(entry).toMatchObject({
      id: expect.stringMatching(/^led_/),
      kind: "bounced_cheque",
      invoice_id: input.invoice_id,
      amount_minor: amount,
      currency: "USD",
      reason: "Unpaid",
      actor_id: actor.actor_id,
      reverses_entry_id: input.payment_entry_id,
    });
    expect(await store.sumLedgerMinor(input.invoice_id)).toBe(4500);
    expect(await store.sumReversalsMinor(input.payment_entry_id)).toBe(amount);
  });

  it("rejects a second bounce", async () => {
    const { store, state, input } = await paid();
    await reverseBouncedCheque(input, actor, store);
    await expect(reverseBouncedCheque(input, actor, store)).rejects.toMatchObject({
      code: "payment_already_reversed", status: 409,
    });
    expect(state.entries).toHaveLength(3);
  });

  it("rejects a full bounce after even a partial refund", async () => {
    const { store, state, input } = await paid();
    await store.appendLedgerEntry({
      ...state.entries[1]!, id: "led_refund", kind: "refund", amount_minor: 1,
      reverses_entry_id: input.payment_entry_id, reason: "Refund",
    });
    await expect(reverseBouncedCheque(input, actor, store)).rejects.toMatchObject({
      status: 409, details: { reversed_minor: 1 },
    });
    expect(state.entries).toHaveLength(3);
  });

  it("rejects a charge and a blank reason without writing", async () => {
    const { store, state, input } = await paid();
    for (const change of [{ payment_entry_id: state.entries[0]!.id }, { reason: "  " }]) {
      await expect(reverseBouncedCheque({ ...input, ...change }, actor, store))
        .rejects.toMatchObject({ status: 400 });
    }
    expect(state.entries).toHaveLength(2);
  });

  it("hides inaccessible invoices and entries belonging to another invoice", async () => {
    const { store, state, input } = await paid();
    const other = await issueInvoice(bill, actor, store);
    await expect(reverseBouncedCheque(input, { ...actor, marina_ids: [] }, store))
      .rejects.toMatchObject({ status: 404 });
    await expect(reverseBouncedCheque({ ...input, invoice_id: other.id }, actor, store))
      .rejects.toMatchObject({ status: 404 });
    expect(state.entries).toHaveLength(3);
  });
});
