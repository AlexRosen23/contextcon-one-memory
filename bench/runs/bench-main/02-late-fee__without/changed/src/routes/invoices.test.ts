import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "../clock.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, postInvoice, postInvoiceLateFee, postInvoiceVoid } from "./invoices.js";

beforeEach(() => setLogSink(() => {}));
afterEach(() => {
  resetClock();
  resetLogSink();
});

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

describe("postInvoiceLateFee", () => {
  it("charges once, replays a retry and shows the fee on the invoice", async () => {
    setClock(() => "2026-03-02T11:04:00Z");
    const { deps, invoice_id } = await issued();
    setClock(() => "2026-03-17T09:00:00Z");
    const request = context({ deps, params: { invoice_id } });

    const first = await postInvoiceLateFee(request);
    expect(first.status).toBe(201);
    expect(await postInvoiceLateFee(request)).toEqual(first);

    const read = await getInvoice(request);
    expect(read.body).toMatchObject({
      invoice: {
        due_date: "2026-03-16",
        balance_minor: 4613,
        late_fee: { amount_minor: 113, applied_at: "2026-03-17T09:00:00Z" },
      },
    });
  });
});
