import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { postInvoice } from "./invoices.js";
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

describe("postPayment", () => {
  it("returns 201 with the payment under its own key", async () => {
    const { deps, body } = await issued();
    const response = await postPayment(context({ deps, body }));

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ payment: { amount_minor: 4500, currency: "USD" } });
  });

  it("credits once when the client retries", async () => {
    const { deps, body } = await issued();
    const first = await postPayment(context({ deps, body }));
    const retry = await postPayment(context({ deps, body }));

    expect(retry).toEqual(first);
    expect(deps.state.entries.filter((entry) => entry.kind === "payment")).toHaveLength(1);
  });

  it("requires an idempotency key", async () => {
    const { deps, body } = await issued();
    await expect(
      postPayment(context({ deps, body, idempotency_key: undefined })),
    ).rejects.toMatchObject({ code: "idempotency_key_required" });
  });

  it("rejects an unknown field", async () => {
    const { deps, body } = await issued();
    await expect(
      postPayment(context({ deps, body: { ...body, note: "hi" } })),
    ).rejects.toMatchObject({ code: "unknown_field", details: { fields: ["note"] } });
  });

  it("rejects a caller without credentials", async () => {
    await expect(postPayment(context({ actor_id: "" }))).rejects.toMatchObject({ status: 401 });
  });
});
