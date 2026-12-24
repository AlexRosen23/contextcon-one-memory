import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { recordPayment } from "./payments.js";
import { parseWriteOffInvoice, writeOffInvoice } from "./writeOffs.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const reason = "Boat owner left; debt is uncollectable.";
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

async function issued() {
  const deps = memoryDeps();
  const invoice = await issueInvoice(
    { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
    actor,
    deps.store,
  );
  const pay = (amount_minor: number) =>
    recordPayment({ invoice_id: invoice.id, amount_minor, currency: "USD" }, actor, deps.store);
  return { ...deps, invoice, id: invoice.id, pay };
}

describe("writeOffInvoice", () => {
  it("appends a write_off entry for what is still owed and keeps the history", async () => {
    const { store, state, id, pay } = await issued();
    await pay(1000);

    const writeOff = await writeOffInvoice(id, { reason }, actor, store);

    expect(writeOff).toEqual({
      ledger_entry_id: expect.stringMatching(/^led_/),
      invoice_id: id,
      amount_minor: 3500,
      currency: "USD",
      reason,
      created_at: "2026-03-02T11:04:00Z",
    });
    expect(state.entries.map((entry) => entry.kind)).toEqual(["charge", "payment", "write_off"]);
    expect(state.entries[2]).toMatchObject({ amount_minor: -3500, actor_id: "usr_1", reason });
    expect(await store.sumLedgerMinor(id)).toBe(0);
    expect(await store.sumWrittenOffMinor(id)).toBe(3500);
    expect(state.invoices.get(id)).toMatchObject({ amount_minor: 4500, voided_at: null });
  });

  it("logs the amount but not the free-text reason", async () => {
    const { store, id } = await issued();
    await writeOffInvoice(id, { reason }, actor, store);

    expect(logged.at(-1)).toContain('"event":"invoice_written_off"');
    expect(logged.at(-1)).toContain('"amount_minor":4500');
    expect(logged.join("")).not.toContain(reason);
  });

  it("refuses a second write-off", async () => {
    const { store, state, id } = await issued();
    await writeOffInvoice(id, { reason }, actor, store);

    await expect(writeOffInvoice(id, { reason }, actor, store)).rejects.toMatchObject({
      code: "invoice_written_off",
      status: 409,
    });
    expect(state.entries).toHaveLength(2);
  });

  it("refuses a paid invoice", async () => {
    const { store, id, pay } = await issued();
    await pay(4500);

    await expect(writeOffInvoice(id, { reason }, actor, store)).rejects.toMatchObject({
      code: "invoice_already_paid",
    });
  });

  it("refuses a void invoice", async () => {
    const { store, id } = await issued();
    await voidInvoice(id, actor, store);

    await expect(writeOffInvoice(id, { reason }, actor, store)).rejects.toMatchObject({
      status: 400,
    });
  });

  it("hides another marina's invoice", async () => {
    const { store, id } = await issued();
    const stranger = { ...actor, marina_ids: ["mar_999"] };

    await expect(writeOffInvoice(id, { reason }, stranger, store)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("is not reported as paid when a payment or void follows", async () => {
    const { store, id, pay } = await issued();
    await writeOffInvoice(id, { reason }, actor, store);

    await expect(pay(100)).rejects.toMatchObject({ code: "invoice_written_off" });
    await expect(voidInvoice(id, actor, store)).rejects.toMatchObject({
      code: "invoice_written_off",
    });
  });
});

describe("parseWriteOffInvoice", () => {
  it("trims the reason", () => {
    expect(parseWriteOffInvoice({ reason: "  gone  " })).toEqual({ reason: "gone" });
  });

  it("rejects a missing, blank or non-string reason and extra fields", () => {
    for (const body of [{}, { reason: "   " }, { reason: 5 }]) {
      expect(() => parseWriteOffInvoice(body)).toThrow("reason is required");
    }
    expect(() => parseWriteOffInvoice({ reason, amount_minor: 1 })).toThrow("does not accept");
  });
});
