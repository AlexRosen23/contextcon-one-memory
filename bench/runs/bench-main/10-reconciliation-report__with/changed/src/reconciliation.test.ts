import { beforeEach, describe, expect, it } from "vitest";
import type { LedgerEntryRow } from "./db/pool.js";
import { memoryDeps } from "./memoryStore.js";
import { parseReportMonth, reconcileMonth } from "./reconciliation.js";
import type { Actor } from "./store.js";

const actor: Actor = { request_id: "req_1", actor_id: "usr_1", marina_ids: ["mar_221"] };
let deps: ReturnType<typeof memoryDeps>;

beforeEach(() => {
  deps = memoryDeps();
});

function invoice(id: string, currency = "USD", marina_id = "mar_221"): void {
  deps.state.invoices.set(id, {
    id,
    marina_id,
    berth_id: "brt_1",
    amount_minor: 1,
    currency,
    created_at: "2026-01-01T00:00:00Z",
    voided_at: null,
  });
}

function entry(
  invoice_id: string,
  kind: LedgerEntryRow["kind"],
  amount_minor: number,
  created_at: string,
): void {
  deps.state.entries.push({
    id: `led_${deps.state.entries.length}`,
    invoice_id,
    kind,
    amount_minor,
    currency: deps.state.invoices.get(invoice_id)?.currency ?? "USD",
    actor_id: "usr_1",
    reason: kind === "adjustment" ? "correction" : null,
    created_at,
  });
}

const march = () => reconcileMonth("mar_221", parseReportMonth("2026-03"), actor, deps.store);

describe("parseReportMonth", () => {
  it("bounds a month in UTC, start inclusive and end exclusive", () => {
    expect(parseReportMonth("2026-12")).toEqual({
      month: "2026-12",
      period_start_at: "2026-12-01T00:00:00Z",
      period_end_at: "2027-01-01T00:00:00Z",
    });
    expect(parseReportMonth("2026-02").period_end_at).toBe("2026-03-01T00:00:00Z");
  });

  it.each(["2026-13", "2026-00", "2026-3", "2026-03-01", "", undefined])("rejects %s", (value) => {
    expect(() => parseReportMonth(value)).toThrow(
      expect.objectContaining({ code: "invalid_request" }),
    );
  });
});

describe("reconcileMonth", () => {
  it("totals billed and received, and carries the earlier balance forward", async () => {
    invoice("inv_1");
    entry("inv_1", "charge", 1000, "2026-02-10T00:00:00Z");
    entry("inv_1", "payment", -400, "2026-02-20T00:00:00Z");
    entry("inv_1", "charge", 500, "2026-03-05T00:00:00Z");
    entry("inv_1", "payment", -700, "2026-03-06T00:00:00Z");

    expect((await march()).currencies).toEqual([
      {
        currency: "USD",
        opening_balance_minor: 600,
        billed_minor: 500,
        received_minor: 700,
        adjusted_minor: 0,
        closing_balance_minor: 400,
      },
    ]);
  });

  it("counts the first instant of the month and not the first of the next", async () => {
    invoice("inv_1");
    entry("inv_1", "charge", 1, "2026-02-28T23:59:59Z");
    entry("inv_1", "charge", 20, "2026-03-01T00:00:00Z");
    entry("inv_1", "charge", 300, "2026-03-31T23:59:59Z");
    entry("inv_1", "charge", 4000, "2026-04-01T00:00:00Z");

    expect((await march()).currencies[0]).toMatchObject({
      opening_balance_minor: 1,
      billed_minor: 320,
      closing_balance_minor: 321,
    });
  });

  it("shows a void as an adjustment, leaving what was billed", async () => {
    invoice("inv_1");
    entry("inv_1", "charge", 900, "2026-03-02T00:00:00Z");
    entry("inv_1", "adjustment", -900, "2026-03-03T00:00:00Z");

    expect((await march()).currencies[0]).toMatchObject({
      billed_minor: 900,
      received_minor: 0,
      adjusted_minor: -900,
      closing_balance_minor: 0,
    });
  });

  it("keeps currencies apart, ordered by code", async () => {
    invoice("inv_1", "USD");
    invoice("inv_2", "GBP");
    entry("inv_1", "charge", 100, "2026-03-02T00:00:00Z");
    entry("inv_2", "charge", 200, "2026-03-02T00:00:00Z");

    expect((await march()).currencies.map((row) => [row.currency, row.billed_minor])).toEqual([
      ["GBP", 200],
      ["USD", 100],
    ]);
  });

  it("ignores other marinas", async () => {
    invoice("inv_1", "USD", "mar_999");
    entry("inv_1", "charge", 100, "2026-03-02T00:00:00Z");

    expect((await march()).currencies).toEqual([]);
  });

  it("omits a currency settled before the month, but keeps one still owed", async () => {
    invoice("inv_1", "USD");
    invoice("inv_2", "EUR");
    entry("inv_1", "charge", 100, "2026-01-02T00:00:00Z");
    entry("inv_1", "payment", -100, "2026-01-03T00:00:00Z");
    entry("inv_2", "charge", 50, "2026-01-02T00:00:00Z");

    expect((await march()).currencies).toEqual([
      expect.objectContaining({ currency: "EUR", closing_balance_minor: 50 }),
    ]);
  });

  it("reports another actor's marina as not found", async () => {
    await expect(
      reconcileMonth("mar_999", parseReportMonth("2026-03"), actor, deps.store),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
