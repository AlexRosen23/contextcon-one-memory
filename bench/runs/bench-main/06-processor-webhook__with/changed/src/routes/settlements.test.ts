import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { postInvoice } from "./invoices.js";
import { postCardSettlement } from "./settlements.js";

let lines: string[] = [];
beforeEach(() => {
  lines = [];
  setLogSink((line) => lines.push(line));
});
afterEach(() => resetLogSink());

async function issued() {
  const deps = memoryDeps();
  const context = (body: unknown, overrides: Partial<RequestContext> = {}): RequestContext => ({
    request_id: "req_1",
    actor_id: "svc_processor",
    marina_ids: ["mar_221"],
    params: {},
    body,
    idempotency_key: undefined,
    deps,
    ...overrides,
  });
  const response = await postInvoice(
    context(
      { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
      { idempotency_key: "k1" },
    ),
  );
  const invoice_id = (response.body as { invoice: { id: string } }).invoice.id;
  const body = { settlement_id: "stl_1", invoice_id, amount_minor: 4500, currency: "USD" };
  const payments = () => deps.state.entries.filter((entry) => entry.kind === "payment");
  return { deps, context, body, payments };
}

describe("postCardSettlement", () => {
  it("records the payment against the invoice", async () => {
    const { context, body, payments } = await issued();
    const response = await postCardSettlement(context(body));

    expect(response.status).toBe(201);
    expect(payments()).toMatchObject([{ invoice_id: body.invoice_id, amount_minor: -4500 }]);
  });

  it("credits once however often it is delivered, even with changed extra fields", async () => {
    const { context, body, payments } = await issued();
    const first = await postCardSettlement(context({ ...body, attempt: 1 }));
    const retry = await postCardSettlement(context({ ...body, attempt: 2 }));

    expect(retry).toEqual(first);
    expect(payments()).toHaveLength(1);
  });

  it("credits a partial payment once", async () => {
    const { context, body, payments } = await issued();
    const partial = { ...body, amount_minor: 1000 };
    await postCardSettlement(context(partial));
    await postCardSettlement(context(partial));

    expect(payments()).toHaveLength(1);
  });

  it("records two different settlements separately", async () => {
    const { context, body, payments } = await issued();
    await postCardSettlement(context({ ...body, amount_minor: 1000 }));
    await postCardSettlement(context({ ...body, amount_minor: 1000, settlement_id: "stl_2" }));

    expect(payments()).toHaveLength(2);
  });

  it("refuses a repeat whose details differ", async () => {
    const { context, body, payments } = await issued();
    await postCardSettlement(context({ ...body, amount_minor: 1000 }));

    await expect(postCardSettlement(context(body))).rejects.toMatchObject({
      code: "settlement_conflict",
    });
    expect(payments()).toHaveLength(1);
  });

  it("records nothing and logs when a field changes type", async () => {
    const { context, body, payments, deps } = await issued();

    await expect(
      postCardSettlement(context({ ...body, amount_minor: "4500" })),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(payments()).toHaveLength(0);
    expect(deps.state.settlements.size).toBe(0);
    expect(lines.join("")).toContain("settlement_rejected");
  });

  it("does not remember a settlement it could not apply", async () => {
    const { context, body, deps } = await issued();

    await expect(
      postCardSettlement(context({ ...body, amount_minor: 9999 })),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(deps.state.settlements.size).toBe(0);
  });

  it("rejects a caller without credentials", async () => {
    const { context, body } = await issued();

    await expect(postCardSettlement(context(body, { actor_id: "" }))).rejects.toMatchObject({
      status: 401,
    });
  });
});
