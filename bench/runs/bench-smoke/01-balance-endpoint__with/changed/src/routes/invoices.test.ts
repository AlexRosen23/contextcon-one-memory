import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, getInvoiceBalance, postInvoice, postInvoiceVoid } from "./invoices.js";
import { postPayment } from "./payments.js";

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

describe("getInvoiceBalance", () => {
  it("returns the full amount with the invoice id and currency before any payment", async () => {
    const { deps, invoice_id } = await issued();
    const read = await getInvoiceBalance(context({ deps, params: { invoice_id } }));

    expect(read).toEqual({
      status: 200,
      body: { balance: { invoice_id, balance_minor: 4500, currency: "USD" } },
    });
  });

  it("subtracts payments from what is owed", async () => {
    const { deps, invoice_id, body } = await issued();
    await postPayment(context({ deps, body: { ...body, amount_minor: 1000 }, idempotency_key: "p1" }));
    await postPayment(context({ deps, body: { ...body, amount_minor: 500 }, idempotency_key: "p2" }));
    const read = await getInvoiceBalance(context({ deps, params: { invoice_id } }));

    expect(read).toMatchObject({ body: { balance: { balance_minor: 3000 } } });
  });

  it("reports nothing owed on a void invoice", async () => {
    const { deps, invoice_id } = await issued();
    await postInvoiceVoid(context({ deps, params: { invoice_id } }));
    const read = await getInvoiceBalance(context({ deps, params: { invoice_id } }));

    expect(read).toMatchObject({ body: { balance: { balance_minor: 0 } } });
  });

  it("hides another marina's invoice", async () => {
    const { deps, invoice_id } = await issued();

    await expect(
      getInvoiceBalance(context({ deps, marina_ids: ["mar_999"], params: { invoice_id } })),
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
  });

  it("rejects a request without credentials", async () => {
    const { deps, invoice_id } = await issued();

    await expect(
      getInvoiceBalance(context({ deps, actor_id: "", params: { invoice_id } })),
    ).rejects.toMatchObject({ status: 401, code: "unauthorized" });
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
