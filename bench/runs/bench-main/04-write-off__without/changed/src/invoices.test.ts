import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import {
  issueInvoice,
  parseIssueInvoice,
  parseWriteOff,
  voidInvoice,
  writeOffInvoice,
} from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const input = { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" };

beforeEach(() => {
  setClock(() => "2026-03-02T11:04:00Z");
  setLogSink(() => {});
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

describe("issueInvoice", () => {
  it("stores the invoice and appends a charge", async () => {
    const { store, state } = memoryDeps();
    const invoice = await issueInvoice(input, actor, store);

    expect(invoice).toMatchObject({ created_at: "2026-03-02T11:04:00Z", voided_at: null, written_off_at: null });
    expect(state.entries).toEqual([
      expect.objectContaining({ kind: "charge", amount_minor: 4500, invoice_id: invoice.id }),
    ]);
  });

  it("hides a marina the actor cannot see", async () => {
    const { store } = memoryDeps();
    await expect(
      issueInvoice({ ...input, marina_id: "mar_999" }, actor, store),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("voidInvoice", () => {
  it("appends a compensating adjustment and keeps the billed figure", async () => {
    const { store, state } = memoryDeps();
    const { id } = await issueInvoice(input, actor, store);
    await voidInvoice(id, actor, store);

    expect(await store.sumLedgerMinor(id)).toBe(0);
    expect(state.entries).toHaveLength(2);
    expect(state.entries[1]).toMatchObject({ kind: "adjustment", reason: "invoice voided" });
    expect(state.invoices.get(id)).toMatchObject({
      amount_minor: 4500,
      voided_at: "2026-03-02T11:04:00Z",
    });
  });

  it("refuses to void twice", async () => {
    const { store } = memoryDeps();
    const { id } = await issueInvoice(input, actor, store);
    await voidInvoice(id, actor, store);

    await expect(voidInvoice(id, actor, store)).rejects.toMatchObject({ status: 400 });
  });

  it("reports an unknown invoice as not found", async () => {
    const { store } = memoryDeps();
    await expect(voidInvoice("inv_404", actor, store)).rejects.toMatchObject({ status: 404 });
  });
});

describe("writeOffInvoice", () => {
  const reason = "Owner left the marina; uncollectable.";

  async function partlyPaid() {
    const deps = memoryDeps();
    const { id } = await issueInvoice(input, actor, deps.store);
    await recordPayment({ invoice_id: id, amount_minor: 1500, currency: "USD" }, actor, deps.store);
    return { ...deps, id };
  }

  it("clears only the remaining balance with an adjustment carrying the reason", async () => {
    const { store, state, id } = await partlyPaid();
    await writeOffInvoice(id, reason, actor, store);

    expect(await store.sumLedgerMinor(id)).toBe(0);
    expect(state.entries).toHaveLength(3);
    expect(state.entries[2]).toMatchObject({
      kind: "adjustment",
      amount_minor: -3000,
      currency: "USD",
      actor_id: "usr_1",
      reason,
    });
    expect(state.invoices.get(id)).toMatchObject({
      amount_minor: 4500,
      voided_at: null,
      written_off_at: "2026-03-02T11:04:00Z",
    });
  });

  it("refuses to write off twice", async () => {
    const { store, state, id } = await partlyPaid();
    await writeOffInvoice(id, reason, actor, store);

    await expect(writeOffInvoice(id, reason, actor, store)).rejects.toThrow("already written off");
    expect(state.entries).toHaveLength(3);
  });

  it("refuses a paid invoice", async () => {
    const { store, id } = await partlyPaid();
    await recordPayment({ invoice_id: id, amount_minor: 3000, currency: "USD" }, actor, store);

    await expect(writeOffInvoice(id, reason, actor, store)).rejects.toMatchObject({
      code: "invoice_already_paid",
    });
  });

  it("refuses a void invoice", async () => {
    const { store } = memoryDeps();
    const { id } = await issueInvoice(input, actor, store);
    await voidInvoice(id, actor, store);

    await expect(writeOffInvoice(id, reason, actor, store)).rejects.toThrow("void");
  });

  it("hides an invoice the actor cannot see", async () => {
    const { store, state, id } = await partlyPaid();

    await expect(
      writeOffInvoice(id, reason, { ...actor, marina_ids: [] }, store),
    ).rejects.toMatchObject({ status: 404 });
    expect(state.entries).toHaveLength(2);
  });

  it("cannot then be paid or voided", async () => {
    const { store, id } = await partlyPaid();
    await writeOffInvoice(id, reason, actor, store);

    await expect(
      recordPayment({ invoice_id: id, amount_minor: 1, currency: "USD" }, actor, store),
    ).rejects.toThrow("written-off invoice cannot be paid");
    await expect(voidInvoice(id, actor, store)).rejects.toThrow(
      "written-off invoice cannot be voided",
    );
  });
});

describe("parseWriteOff", () => {
  it("narrows and trims a valid body", () => {
    expect(parseWriteOff({ reason: "  gone  " })).toEqual({ reason: "gone" });
  });

  it("rejects a missing, blank, non-text or overlong reason and extra fields", () => {
    for (const body of [{}, { reason: "   " }, { reason: 5 }, { reason: "x".repeat(501) }]) {
      expect(() => parseWriteOff(body)).toThrow("reason");
    }
    expect(() => parseWriteOff({ reason: "x", amount_minor: 1 })).toThrow("does not accept");
  });
});

describe("parseIssueInvoice", () => {
  it("narrows a valid body", () => {
    expect(parseIssueInvoice(input)).toEqual(input);
  });

  it("rejects bad ids, currencies and extra fields", () => {
    expect(() => parseIssueInvoice({ ...input, berth_id: "19" })).toThrow("prefixed ids");
    expect(() => parseIssueInvoice({ ...input, currency: "usd" })).toThrow("ISO-4217");
    expect(() => parseIssueInvoice({ ...input, memo: "x" })).toThrow("does not accept");
  });
});
