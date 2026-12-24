import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { applyLateFee } from "./lateFees.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const input = { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" };
// Issued 2026-03-02, so due 2026-03-16.
const ISSUED = "2026-03-02T11:04:00Z";
const LAST_DUE_INSTANT = "2026-03-16T23:59:59Z";
const OVERDUE = "2026-03-17T00:00:00Z";

const at = (instant: string) => setClock(() => instant);
let logs: string[] = [];

beforeEach(() => {
  logs = [];
  at(ISSUED);
  setLogSink((line) => logs.push(line));
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

async function issued(amount_minor = 4500) {
  const deps = memoryDeps();
  const { id } = await issueInvoice({ ...input, amount_minor }, actor, deps.store);
  const pay = (paid: number) =>
    recordPayment({ invoice_id: id, amount_minor: paid, currency: "USD" }, actor, deps.store);
  return { ...deps, id, pay };
}

describe("applyLateFee", () => {
  it("adds 2.5% to what is owed and records when and why", async () => {
    const { store, id } = await issued();
    at(OVERDUE);
    const entry = await applyLateFee(id, actor, store);

    // 112.5 minor units rounds half up.
    expect(entry).toMatchObject({
      kind: "late_fee",
      amount_minor: 113,
      currency: "USD",
      actor_id: "usr_1",
      created_at: OVERDUE,
      reason: "late fee of 2.5% on $45.00: $45.00 unpaid after due date 2026-03-16",
    });
    expect(await store.sumLedgerMinor(id)).toBe(4613);
    expect(logs.at(-1)).toContain("late_fee_applied");
  });

  it("is not due until the due date has ended", async () => {
    const { store, id } = await issued();
    at(LAST_DUE_INSTANT);

    await expect(applyLateFee(id, actor, store)).rejects.toMatchObject({ status: 400 });
    expect(await store.sumLedgerMinor(id)).toBe(4500);
  });

  it("applies only once", async () => {
    const { store, id } = await issued();
    at(OVERDUE);
    await applyLateFee(id, actor, store);
    at("2026-05-01T00:00:00Z");

    await expect(applyLateFee(id, actor, store)).rejects.toThrow("already has a late fee");
    expect(await store.sumLedgerMinor(id)).toBe(4613);
  });

  it("charges on the invoice total after a part payment, and the fee can be paid", async () => {
    const { store, id, pay } = await issued();
    await pay(4000);
    at(OVERDUE);

    expect(await applyLateFee(id, actor, store)).toMatchObject({ amount_minor: 113 });
    await pay(613);
    expect(await store.sumLedgerMinor(id)).toBe(0);
  });

  it("does not charge an invoice paid on its due date", async () => {
    const { store, id, pay } = await issued();
    at(LAST_DUE_INSTANT);
    await pay(4500);
    at(OVERDUE);

    await expect(applyLateFee(id, actor, store)).rejects.toMatchObject({ status: 409 });
    expect(await store.sumLedgerMinor(id)).toBe(0);
  });

  it("still charges an invoice paid after its due date", async () => {
    const { store, id, pay } = await issued();
    at(OVERDUE);
    await pay(4500);
    await applyLateFee(id, actor, store);

    expect(await store.sumLedgerMinor(id)).toBe(113);
  });

  it("refuses a void invoice, a hidden invoice and a fee that rounds to zero", async () => {
    const voided = await issued();
    await voidInvoice(voided.id, actor, voided.store);
    const small = await issued(19);
    const hidden = await issued();
    at(OVERDUE);

    await expect(applyLateFee(voided.id, actor, voided.store)).rejects.toThrow("void");
    await expect(applyLateFee(small.id, actor, small.store)).rejects.toThrow("rounds to zero");
    await expect(
      applyLateFee(hidden.id, { ...actor, marina_ids: [] }, hidden.store),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("is cleared along with the charge when an unpaid invoice is voided", async () => {
    const { store, id } = await issued();
    at(OVERDUE);
    await applyLateFee(id, actor, store);
    await voidInvoice(id, actor, store);

    expect(await store.sumLedgerMinor(id)).toBe(0);
  });
});
