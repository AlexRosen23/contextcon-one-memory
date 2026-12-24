import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, postInvoice, postInvoiceVoid, postInvoiceWriteOff } from "./invoices.js";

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

describe("postInvoiceWriteOff", () => {
  const body = { reason: "uncollectable" };

  it("returns 201, replays by key, and reads back as written off", async () => {
    const { deps, invoice_id } = await issued();
    const request = context({ deps, params: { invoice_id }, body });
    const first = await postInvoiceWriteOff(request);
    const replay = await postInvoiceWriteOff(request);
    const read = await getInvoice(context({ deps, params: { invoice_id } }));

    expect(first).toMatchObject({ status: 201, body: { write_off: { amount_minor: 4500 } } });
    expect(replay).toEqual(first);
    expect(read).toMatchObject({
      body: { invoice: { balance_minor: 0, written_off_minor: 4500 } },
    });
  });

  it("does not replay one invoice's write-off for another", async () => {
    const { deps, invoice_id } = await issued();
    await postInvoiceWriteOff(context({ deps, params: { invoice_id }, body }));

    await expect(
      postInvoiceWriteOff(context({ deps, params: { invoice_id: "inv_other" }, body })),
    ).rejects.toMatchObject({ code: "idempotency_key_reused" });
  });
});
