import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice, parseIssueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";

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

    expect(invoice).toMatchObject({ created_at: "2026-03-02T11:04:00Z", voided_at: null });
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
