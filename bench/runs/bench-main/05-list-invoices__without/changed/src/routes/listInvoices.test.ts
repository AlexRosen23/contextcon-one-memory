import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InvoiceRow } from "../db/pool.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getMarinaInvoices } from "./invoices.js";

beforeEach(() => setLogSink(() => {}));
afterEach(() => resetLogSink());

type Deps = ReturnType<typeof memoryDeps>;
interface Page {
  invoices: (InvoiceRow & { balance_minor: number })[];
  next_cursor: string | null;
}

async function seed(deps: Deps, id: string, created_at: string, marina_id = "mar_221") {
  await deps.store.insertInvoice({
    id,
    marina_id,
    berth_id: "brt_19",
    amount_minor: 4500,
    currency: "USD",
    created_at,
    voided_at: null,
  });
}

function list(deps: Deps, query: Record<string, string> = {}, marina_id = "mar_221") {
  const ctx: RequestContext = {
    request_id: "req_1",
    actor_id: "usr_1",
    marina_ids: ["mar_221"],
    params: { marina_id },
    query,
    body: undefined,
    idempotency_key: undefined,
    deps,
  };
  return getMarinaInvoices(ctx);
}

async function page(deps: Deps, query?: Record<string, string>): Promise<Page> {
  return (await list(deps, query)).body as Page;
}

const ids = (result: Page) => result.invoices.map((invoice) => invoice.id);
const at = (second: number) => `2026-03-02T11:00:${String(second).padStart(2, "0")}Z`;

describe("getMarinaInvoices", () => {
  it("lists only that marina's invoices, newest first", async () => {
    const deps = memoryDeps();
    await seed(deps, "inv_b", at(2));
    await seed(deps, "inv_a", at(3));
    await seed(deps, "inv_c", at(1));
    await seed(deps, "inv_other", at(4), "mar_999");

    const response = await list(deps);

    expect(response.status).toBe(200);
    expect(ids(response.body as Page)).toEqual(["inv_a", "inv_b", "inv_c"]);
    expect((response.body as Page).next_cursor).toBeNull();
  });

  it("includes each invoice's ledger balance", async () => {
    const deps = memoryDeps();
    await seed(deps, "inv_a", at(2));
    await seed(deps, "inv_b", at(1));
    for (const [id, amount_minor] of [["led_1", 4500], ["led_2", -1000]] as const) {
      await deps.store.appendLedgerEntry({
        id,
        invoice_id: "inv_a",
        kind: amount_minor > 0 ? "charge" : "payment",
        amount_minor,
        currency: "USD",
        actor_id: "usr_1",
        reason: null,
        created_at: at(2),
      });
    }

    const result = await page(deps);

    expect(result.invoices.map((invoice) => invoice.balance_minor)).toEqual([3500, 0]);
  });

  it("pages through invoices created in the same second without gaps or repeats", async () => {
    const deps = memoryDeps();
    for (const id of ["inv_1", "inv_2", "inv_3", "inv_4", "inv_5"]) await seed(deps, id, at(1));

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const result: Page = await page(deps, { limit: "2", ...(cursor ? { cursor } : {}) });
      seen.push(...ids(result));
      cursor = result.next_cursor;
    } while (cursor !== null);

    expect(seen).toEqual(["inv_5", "inv_4", "inv_3", "inv_2", "inv_1"]);
  });

  it("does not shift later pages when a newer invoice arrives", async () => {
    const deps = memoryDeps();
    for (const second of [1, 2, 3]) await seed(deps, `inv_${second}`, at(second));
    const first = await page(deps, { limit: "2" });
    await seed(deps, "inv_4", at(4));

    const second = await page(deps, { limit: "2", cursor: first.next_cursor ?? "" });

    expect(ids(second)).toEqual(["inv_1"]);
  });

  it("returns no cursor when the last page is exactly full", async () => {
    const deps = memoryDeps();
    await seed(deps, "inv_1", at(1));
    await seed(deps, "inv_2", at(2));

    expect((await page(deps, { limit: "2" })).next_cursor).toBeNull();
  });

  it("returns 50 by default and at most 100", async () => {
    const deps = memoryDeps();
    for (let n = 100; n < 201; n += 1) await seed(deps, `inv_${n}`, at(1));

    expect((await page(deps)).invoices).toHaveLength(50);
    expect((await page(deps, { limit: "100" })).invoices).toHaveLength(100);
  });

  it.each(["0", "101", "-1", "1.5", "abc", "", "1e1"])("rejects limit %j", async (limit) => {
    await expect(list(memoryDeps(), { limit })).rejects.toMatchObject({ code: "invalid_request" });
  });

  it.each([
    "",
    "nonsense",
    Buffer.from('{"a":1}').toString("base64url"),
    Buffer.from('["yesterday","inv_1"]').toString("base64url"),
    Buffer.from('["2026-03-02T11:00:00Z","x"]').toString("base64url"),
    Buffer.from('["2026-99-99T11:00:00Z","inv_1"]').toString("base64url"),
  ])("rejects cursor %j", async (cursor) => {
    await expect(list(memoryDeps(), { cursor })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("rejects unknown query parameters", async () => {
    await expect(list(memoryDeps(), { offset: "2" })).rejects.toMatchObject({
      code: "unknown_field",
    });
  });

  it("reports a marina the actor cannot see as not found", async () => {
    await expect(list(memoryDeps(), {}, "mar_999")).rejects.toMatchObject({ status: 404 });
  });

  it("requires credentials", async () => {
    await expect(
      getMarinaInvoices({
        request_id: "req_1",
        actor_id: "",
        marina_ids: [],
        params: { marina_id: "mar_221" },
        body: undefined,
        idempotency_key: undefined,
        deps: memoryDeps(),
      }),
    ).rejects.toMatchObject({ status: 401 });
  });
});
