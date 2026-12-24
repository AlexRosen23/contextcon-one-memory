import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import { postBerthTransfer } from "./berthTransfers.js";
import type { RequestContext } from "./context.js";
import { getInvoice, postInvoice } from "./invoices.js";

beforeEach(() => setLogSink(() => {}));
afterEach(() => resetLogSink());

const body = {
  to_berth_id: "brt_20",
  effective_on: "2026-03-11",
  period_start_on: "2026-03-01",
  period_end_on: "2026-03-31",
};

async function setup() {
  const deps = memoryDeps();
  deps.state.berths.set("brt_20", { id: "brt_20", marina_id: "mar_221" });
  const context = (overrides: Partial<RequestContext>): RequestContext => ({
    request_id: "req_1",
    actor_id: "usr_1",
    marina_ids: ["mar_221"],
    params: {},
    body: {},
    idempotency_key: "k1",
    deps,
    ...overrides,
  });
  const issued = await postInvoice(
    context({
      body: { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 3100, currency: "USD" },
    }),
  );
  const invoice_id = (issued.body as { invoice: { id: string } }).invoice.id;
  return { deps, context, params: { invoice_id } };
}

describe("postBerthTransfer", () => {
  it("returns 201 with the transfer and the split, which GET invoice then shows", async () => {
    const { context, params } = await setup();
    const response = await postBerthTransfer(context({ params, body }));
    const berth_charges = [
      { berth_id: "brt_19", amount_minor: 1000 },
      { berth_id: "brt_20", amount_minor: 2100 },
    ];

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      berth_transfer: { from_berth_id: "brt_19", to_berth_id: "brt_20" },
      berth_charges,
    });
    expect((await getInvoice(context({ params }))).body).toMatchObject({
      invoice: { berth_id: "brt_19", berth_charges },
    });
  });

  it("moves once when the client retries", async () => {
    const { deps, context, params } = await setup();
    const first = await postBerthTransfer(context({ params, body }));
    const retry = await postBerthTransfer(context({ params, body }));

    expect(retry).toEqual(first);
    expect(deps.state.transfers).toHaveLength(1);
  });

  it("does not replay a key across invoices", async () => {
    const { context, params } = await setup();
    await postBerthTransfer(context({ params, body }));

    await expect(
      postBerthTransfer(context({ params: { invoice_id: "inv_other" }, body })),
    ).rejects.toMatchObject({ code: "idempotency_key_reused" });
  });

  it("requires an idempotency key and credentials", async () => {
    const { context, params } = await setup();

    await expect(
      postBerthTransfer(context({ params, body, idempotency_key: undefined })),
    ).rejects.toMatchObject({ code: "idempotency_key_required" });
    await expect(
      postBerthTransfer(context({ params, body, actor_id: "" })),
    ).rejects.toMatchObject({ status: 401 });
  });
});
