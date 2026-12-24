import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, postInvoice, postInvoiceTransfer, postInvoiceVoid } from "./invoices.js";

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

describe("postInvoiceTransfer", () => {
  const body = { to_berth_id: "brt_20", effective_on: "2026-03-11" };

  async function movable() {
    const fixture = await issued();
    fixture.deps.state.berths.set("brt_20", "mar_221");
    return fixture;
  }

  it("returns 201, replays a retry and shows the split on the invoice", async () => {
    const { deps, invoice_id } = await movable();
    const request = { deps, body, params: { invoice_id }, idempotency_key: "k2" };
    const first = await postInvoiceTransfer(context(request));
    const retry = await postInvoiceTransfer(context(request));
    const read = await getInvoice(context({ deps, params: { invoice_id } }));

    expect(first.status).toBe(201);
    expect(retry).toEqual(first);
    expect(deps.state.transfers).toHaveLength(1);
    expect(read.body).toMatchObject({
      invoice: { berth_charges: [{ berth_id: "brt_19" }, { berth_id: "brt_20" }] },
    });
  });

  it("does not replay one invoice's transfer for another", async () => {
    const { deps, invoice_id } = await movable();
    await postInvoiceTransfer(context({ deps, body, params: { invoice_id }, idempotency_key: "k2" }));

    await expect(
      postInvoiceTransfer(
        context({ deps, body, params: { invoice_id: "inv_other" }, idempotency_key: "k2" }),
      ),
    ).rejects.toMatchObject({ code: "idempotency_key_reused" });
  });
});

describe("postInvoiceTransfer", () => {
  async function move() {
    const { deps, invoice_id } = await issued();
    deps.state.berths.set("brt_20", "mar_221");
    const body = { to_berth_id: "brt_20", effective_on: "2026-03-11" };
    const request = context({ deps, body, params: { invoice_id } });
    return { deps, invoice_id, request, response: await postInvoiceTransfer(request) };
  }

  it("returns 201 and shows the split on the invoice", async () => {
    const { deps, invoice_id, response } = await move();
    const read = await getInvoice(context({ deps, params: { invoice_id } }));

    expect(response).toMatchObject({
      status: 201,
      body: { transfer: { from_berth_id: "brt_19", to_berth_id: "brt_20" } },
    });
    expect(read).toMatchObject({
      body: {
        invoice: {
          balance_minor: 4500,
          berth_charges: [
            { berth_id: "brt_19", days: 10, amount_minor: 1452 },
            { berth_id: "brt_20", days: 21, amount_minor: 3048 },
          ],
        },
      },
    });
  });

  it("moves once when the client retries", async () => {
    const { deps, request, response } = await move();

    expect(await postInvoiceTransfer(request)).toEqual(response);
    expect(deps.state.transfers).toHaveLength(1);
  });
});
