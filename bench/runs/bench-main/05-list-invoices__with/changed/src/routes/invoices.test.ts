import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { resetClock, setClock } from "../clock.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, getInvoices, postInvoice, postInvoiceVoid } from "./invoices.js";

beforeEach(() => setLogSink(() => {}));
afterEach(() => resetLogSink());

function context(overrides: Partial<RequestContext>): RequestContext {
  return {
    request_id: "req_1",
    actor_id: "usr_1",
    marina_ids: ["mar_221"],
    params: {},
    body: {},
    idempotency_key: "k1",
    deps: memoryDeps(),
    ...overrides,
  };
}

async function issued() {
  const deps = memoryDeps();
  const response = await postInvoice(
    context({
      deps,
      body: { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
    }),
  );
  const invoice_id = (response.body as { invoice: { id: string } }).invoice.id;
  const body = { invoice_id, amount_minor: 4500, currency: "USD" };
  return { deps, response, invoice_id, body };
}

describe("getInvoice", () => {
  it("returns the invoice with its ledger balance", async () => {
    const { deps, invoice_id, response } = await issued();
    const read = await getInvoice(context({ deps, params: { invoice_id } }));

    expect(response.status).toBe(201);
    expect(read).toMatchObject({ status: 200, body: { invoice: { balance_minor: 4500 } } });
  });

  it("reports a missing invoice as not found", async () => {
    await expect(
      getInvoice(context({ params: { invoice_id: "inv_404" } })),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("postInvoiceVoid", () => {
  it("returns 204 with no body", async () => {
    const { deps, invoice_id } = await issued();
    const response = await postInvoiceVoid(context({ deps, params: { invoice_id } }));

    expect(response).toEqual({ status: 204, body: null });
  });

  it("does not replay one invoice's void for another", async () => {
    const { deps, invoice_id } = await issued();
    await postInvoiceVoid(context({ deps, params: { invoice_id } }));

    await expect(
      postInvoiceVoid(context({ deps, params: { invoice_id: "inv_other" } })),
    ).rejects.toMatchObject({ code: "idempotency_key_reused" });
  });
});

describe("getInvoices", () => {
  afterEach(() => resetClock());

  interface Page {
    invoices: { id: string; created_at: string; balance_minor: number }[];
    next_cursor: string | null;
  }

  async function issueAt(deps: ReturnType<typeof memoryDeps>, at: string, marina_id = "mar_221") {
    setClock(() => at);
    const response = await postInvoice(
      context({
        deps,
        marina_ids: [marina_id],
        idempotency_key: `${marina_id}-${deps.state.invoices.size}`,
        body: { marina_id, berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
      }),
    );
    return (response.body as { invoice: { id: string } }).invoice.id;
  }

  async function page(deps: ReturnType<typeof memoryDeps>, query: Record<string, string>) {
    const response = await getInvoices(
      context({ deps, query: { marina_id: "mar_221", ...query } }),
    );
    expect(response.status).toBe(200);
    return response.body as Page;
  }

  it("lists only the marina's invoices, newest first, with balances", async () => {
    const deps = memoryDeps();
    const older = await issueAt(deps, "2026-03-01T10:00:00Z");
    const newer = await issueAt(deps, "2026-03-02T10:00:00Z");
    await issueAt(deps, "2026-03-03T10:00:00Z", "mar_999");

    const body = await page(deps, {});

    expect(body.invoices.map((invoice) => invoice.id)).toEqual([newer, older]);
    expect(body.invoices[0]).toMatchObject({ balance_minor: 4500, voided_at: null });
    expect(body.next_cursor).toBeNull();
  });

  it("pages without skipping or repeating invoices issued in the same second", async () => {
    const deps = memoryDeps();
    const issued: string[] = [];
    for (let i = 0; i < 5; i += 1) issued.push(await issueAt(deps, "2026-03-01T10:00:00Z"));

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const body: Page = await page(deps, { limit: "2", ...(cursor ? { cursor } : {}) });
      seen.push(...body.invoices.map((invoice) => invoice.id));
      cursor = body.next_cursor;
    } while (cursor !== null);

    expect(seen).toEqual([...issued].sort().reverse());
  });

  it("is not shifted by an invoice issued between pages", async () => {
    const deps = memoryDeps();
    const older = await issueAt(deps, "2026-03-01T10:00:00Z");
    await issueAt(deps, "2026-03-02T10:00:00Z");
    const first = await page(deps, { limit: "1" });
    await issueAt(deps, "2026-03-03T10:00:00Z");

    const second = await page(deps, { limit: "1", cursor: first.next_cursor ?? "" });

    expect(second.invoices.map((invoice) => invoice.id)).toEqual([older]);
    expect(second.next_cursor).toBeNull();
  });

  it("returns 50 invoices unless told otherwise", async () => {
    const deps = memoryDeps();
    for (let i = 0; i < 51; i += 1) await issueAt(deps, "2026-03-01T10:00:00Z");

    const body = await page(deps, {});

    expect(body.invoices).toHaveLength(50);
    expect(body.next_cursor).not.toBeNull();
  });

  it("reports another marina as not found", async () => {
    await expect(
      getInvoices(context({ query: { marina_id: "mar_999" } })),
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("rejects a caller without credentials", async () => {
    await expect(getInvoices(context({ actor_id: "" }))).rejects.toMatchObject({ status: 401 });
  });
});
