import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { berthCharges, parseTransferBerth, transferBerth } from "./berthTransfers.js";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
const march = { period_start_on: "2026-03-01", period_end_on: "2026-03-31" };
const move = { to_berth_id: "brt_20", effective_on: "2026-03-11", ...march };

beforeEach(() => {
  setClock(() => "2026-03-11T09:00:00Z");
  setLogSink(() => {});
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

async function booked(amount_minor = 10000) {
  const deps = memoryDeps();
  for (const id of ["brt_19", "brt_20", "brt_21"]) {
    deps.state.berths.set(id, { id, marina_id: "mar_221" });
  }
  deps.state.berths.set("brt_99", { id: "brt_99", marina_id: "mar_999" });
  const { id } = await issueInvoice(
    { marina_id: "mar_221", berth_id: "brt_19", amount_minor, currency: "USD" },
    actor,
    deps.store,
  );
  return { ...deps, invoice_id: id };
}

const sum = (charges: { amount_minor: number }[]) =>
  charges.reduce((total, charge) => total + charge.amount_minor, 0);

describe("transferBerth", () => {
  it("splits the charge by days, the effective day going to the new berth", async () => {
    const { store, invoice_id } = await booked();
    const { berth_charges } = await transferBerth(invoice_id, move, actor, store);

    expect(berth_charges).toEqual([
      { berth_id: "brt_19", from_on: "2026-03-01", to_on: "2026-03-10", days: 10, amount_minor: 3226, currency: "USD" },
      { berth_id: "brt_20", from_on: "2026-03-11", to_on: "2026-03-31", days: 21, amount_minor: 6774, currency: "USD" },
    ]);
    expect(sum(berth_charges)).toBe(10000);
  });

  it("leaves the invoice and ledger as billed", async () => {
    const { store, state, invoice_id } = await booked();
    await transferBerth(invoice_id, move, actor, store);

    expect(state.invoices.get(invoice_id)).toMatchObject({ berth_id: "brt_19", amount_minor: 10000 });
    expect(state.entries).toHaveLength(1);
  });

  it("splits across a second move from the current berth without losing a cent", async () => {
    const { store, invoice_id } = await booked();
    await transferBerth(invoice_id, move, actor, store);
    const { berth_transfer, berth_charges } = await transferBerth(
      invoice_id,
      { ...move, to_berth_id: "brt_21", effective_on: "2026-03-21" },
      actor,
      store,
    );

    expect(berth_transfer.from_berth_id).toBe("brt_20");
    expect(berth_charges.map((charge) => charge.days)).toEqual([10, 10, 11]);
    expect(sum(berth_charges)).toBe(10000);
  });

  it("counts the days of a leap February", async () => {
    const { store, invoice_id } = await booked(2900);
    const { berth_charges } = await transferBerth(
      invoice_id,
      { to_berth_id: "brt_20", effective_on: "2028-02-29", period_start_on: "2028-02-01", period_end_on: "2028-02-29" },
      actor,
      store,
    );

    expect(berth_charges.map((charge) => charge.amount_minor)).toEqual([2800, 100]);
  });

  it.each([
    ["on the first day of the period", { effective_on: "2026-03-01" }, "invalid_request"],
    ["after the period", { effective_on: "2026-04-01" }, "invalid_request"],
    ["over a period longer than a month", { period_end_on: "2026-04-01" }, "invalid_request"],
    ["to the berth the boat is in", { to_berth_id: "brt_19" }, "berth_transfer_conflict"],
    ["to another marina's berth", { to_berth_id: "brt_99" }, "not_found"],
    ["to an unknown berth", { to_berth_id: "brt_404" }, "not_found"],
  ])("refuses a move %s", async (_name, change, code) => {
    const { store, state, invoice_id } = await booked();

    await expect(
      transferBerth(invoice_id, { ...move, ...change }, actor, store),
    ).rejects.toMatchObject({ code });
    expect(state.transfers).toHaveLength(0);
  });

  it.each([
    ["is not after the last one", { effective_on: "2026-03-11" }],
    ["names a different period", { effective_on: "2026-03-21", period_end_on: "2026-03-30" }],
  ])("refuses a second move that %s", async (_name, change) => {
    const { store, invoice_id } = await booked();
    await transferBerth(invoice_id, move, actor, store);

    await expect(
      transferBerth(invoice_id, { ...move, to_berth_id: "brt_21", ...change }, actor, store),
    ).rejects.toMatchObject({ code: "berth_transfer_conflict" });
  });

  it("refuses a void invoice", async () => {
    const { store, invoice_id } = await booked();
    await voidInvoice(invoice_id, actor, store);

    await expect(transferBerth(invoice_id, move, actor, store)).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("hides an invoice the actor cannot see", async () => {
    const { store, invoice_id } = await booked();

    await expect(
      transferBerth(invoice_id, move, { ...actor, marina_ids: [] }, store),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("berthCharges", () => {
  it("is empty for a booking that never moved", async () => {
    const { store, invoice_id } = await booked();
    const invoice = await store.findInvoice(invoice_id);

    expect(berthCharges(invoice!, [])).toEqual([]);
  });
});

describe("parseTransferBerth", () => {
  it("narrows a valid body", () => {
    expect(parseTransferBerth(move)).toEqual(move);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-3-11", "2026-03-11T00:00:00Z", 20260311])(
    "rejects %s as a day",
    (effective_on) => {
      expect(() => parseTransferBerth({ ...move, effective_on })).toThrow("YYYY-MM-DD");
    },
  );

  it("rejects a bad berth id and extra fields", () => {
    expect(() => parseTransferBerth({ ...move, to_berth_id: "20" })).toThrow("prefixed id");
    expect(() => parseTransferBerth({ ...move, note: "x" })).toThrow("does not accept");
  });
});
