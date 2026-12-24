import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { issueInvoice, voidInvoice } from "./invoices.js";
import { resetLogSink, setLogSink } from "./logger.js";
import { memoryDeps } from "./memoryStore.js";
import { berthCharges, parseTransferBerth, transferBerth } from "./transfers.js";

const actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };

beforeEach(() => {
  setClock(() => "2026-03-02T11:04:00Z");
  setLogSink(() => {});
});
afterEach(() => {
  resetClock();
  resetLogSink();
});

async function booked(amount_minor = 10000) {
  const { store, state } = memoryDeps();
  for (const id of ["brt_1", "brt_2", "brt_3"]) state.berths.set(id, "mar_221");
  state.berths.set("brt_other", "mar_999");
  const input = { marina_id: "mar_221", berth_id: "brt_1", amount_minor, currency: "USD" };
  const invoice = await issueInvoice(input, actor, store);
  const move = (to_berth_id: string, effective_on: string) =>
    transferBerth({ invoice_id: invoice.id, to_berth_id, effective_on }, actor, store);
  const charges = async () => berthCharges(invoice, await store.listBerthTransfers(invoice.id));
  return { store, state, invoice, move, charges };
}

const summary = (charges: ReturnType<typeof berthCharges>) =>
  charges.map((c) => [c.berth_id, c.from_on, c.to_on, c.days, c.amount_minor]);

describe("berthCharges", () => {
  it("is empty before any move", async () => {
    const { charges } = await booked();
    expect(await charges()).toEqual([]);
  });

  it("charges the move day to the new berth and loses nothing to rounding", async () => {
    const { move, charges } = await booked();
    await move("brt_2", "2026-03-11");

    expect(summary(await charges())).toEqual([
      ["brt_1", "2026-03-01", "2026-03-10", 10, 3226],
      ["brt_2", "2026-03-11", "2026-03-31", 21, 6774],
    ]);
  });

  it("splits across several moves, including a return to an earlier berth", async () => {
    const { move, charges } = await booked();
    await move("brt_2", "2026-03-11");
    await move("brt_1", "2026-03-21");

    expect(summary(await charges())).toEqual([
      ["brt_1", "2026-03-01", "2026-03-10", 10, 3226],
      ["brt_2", "2026-03-11", "2026-03-20", 10, 3226],
      ["brt_1", "2026-03-21", "2026-03-31", 11, 3548],
    ]);
  });

  it("omits the old berth for a move on the first of the month", async () => {
    const { move, charges } = await booked();
    await move("brt_2", "2026-03-01");

    expect(summary(await charges())).toEqual([
      ["brt_2", "2026-03-01", "2026-03-31", 31, 10000],
    ]);
  });

  it("charges one day for a move on the last day of a leap February", async () => {
    const { move, charges } = await booked(2900);
    await move("brt_2", "2028-02-29");

    expect(summary(await charges())).toEqual([
      ["brt_1", "2028-02-01", "2028-02-28", 28, 2800],
      ["brt_2", "2028-02-29", "2028-02-29", 1, 100],
    ]);
  });
});

describe("transferBerth", () => {
  it("appends the move and leaves the invoice and ledger as issued", async () => {
    const { move, invoice, state } = await booked();
    const transfer = await move("brt_2", "2026-03-11");

    expect(transfer).toMatchObject({
      from_berth_id: "brt_1",
      to_berth_id: "brt_2",
      actor_id: "usr_1",
      created_at: "2026-03-02T11:04:00Z",
    });
    expect(state.transfers).toEqual([transfer]);
    expect(state.invoices.get(invoice.id)).toEqual(invoice);
    expect(state.entries).toHaveLength(1);
  });

  it.each([
    ["the current berth", "brt_1", "2026-03-11", 400],
    ["an unknown berth", "brt_404", "2026-03-11", 404],
    ["another marina's berth", "brt_other", "2026-03-11", 404],
  ])("refuses a move to %s", async (_name, berth, day, status) => {
    const { move, state } = await booked();
    await expect(move(berth, day)).rejects.toMatchObject({ status });
    expect(state.transfers).toEqual([]);
  });

  it.each(["2026-03-11", "2026-03-05", "2026-04-15"])(
    "refuses a second move on %s after one on 11 March",
    async (day) => {
      const { move, state } = await booked();
      await move("brt_2", "2026-03-11");

      await expect(move("brt_3", day)).rejects.toMatchObject({ status: 400 });
      expect(state.transfers).toHaveLength(1);
    },
  );

  it("refuses to move a void invoice", async () => {
    const { move, invoice, store } = await booked();
    await voidInvoice(invoice.id, actor, store);

    await expect(move("brt_2", "2026-03-11")).rejects.toMatchObject({ status: 400 });
  });

  it("hides an invoice from an actor outside its marina", async () => {
    const { invoice, store } = await booked();
    const input = { invoice_id: invoice.id, to_berth_id: "brt_2", effective_on: "2026-03-11" };

    await expect(
      transferBerth(input, { ...actor, marina_ids: ["mar_999"] }, store),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("parseTransferBerth", () => {
  const body = { to_berth_id: "brt_2", effective_on: "2026-03-11" };

  it("narrows a valid body", () => {
    expect(parseTransferBerth("inv_1", body)).toEqual({ invoice_id: "inv_1", ...body });
  });

  it.each(["2026-02-29", "2026-04-31", "2026-13-01", "2026-03-00", "11/03/2026", 20260311])(
    "rejects the date %s",
    (effective_on) => {
      expect(() => parseTransferBerth("inv_1", { ...body, effective_on })).toThrow("YYYY-MM-DD");
    },
  );

  it("rejects a bad berth id and unknown fields", () => {
    expect(() => parseTransferBerth("inv_1", { ...body, to_berth_id: "2" })).toThrow("prefixed");
    expect(() => parseTransferBerth("inv_1", { ...body, memo: "x" })).toThrow("does not accept");
  });
});
