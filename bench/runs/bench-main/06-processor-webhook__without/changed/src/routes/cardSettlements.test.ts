import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "../clock.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import { postCardSettlement } from "./cardSettlements.js";
import type { RequestContext } from "./context.js";
import { postInvoice, postInvoiceVoid } from "./invoices.js";

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  setLogSink((line) => logs.push(line));
});
afterEach(() => {
  resetLogSink();
  resetClock();
});

function context(overrides: Partial<RequestContext>): RequestContext {
  return {
    request_id: "req_1",
    actor_id: "svc_card_processor",
    marina_ids: ["mar_221"],
    params: {},
    body: {},
    idempotency_key: undefined,
    deps: memoryDeps(),
    ...overrides,
  };
}

async function issued() {
  const deps = memoryDeps();
  const response = await postInvoice(
    context({
      deps,
      idempotency_key: "issue-1",
      body: { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
    }),
  );
  const invoice_id = (response.body as { invoice: { id: string } }).invoice.id;
  const body = { settlement_id: "stl_77", invoice_id, amount_minor: 1500, currency: "USD" };
  const payments = () => deps.state.entries.filter((entry) => entry.kind === "payment");
  return { deps, invoice_id, body, payments };
}

describe("postCardSettlement", () => {
  it("records the payment against the invoice without an Idempotency-Key header", async () => {
    const { deps, invoice_id, body, payments } = await issued();
    const response = await postCardSettlement(context({ deps, body }));
    expect(response).toMatchObject({
      status: 200,
      body: { settlement: { settlement_id: "stl_77", invoice_id } },
    });
    expect(payments()).toMatchObject([{ invoice_id, amount_minor: -1500, currency: "USD" }]);
  });

  it("credits once however often the settlement is redelivered", async () => {
    const { deps, body, payments } = await issued();
    const first = await postCardSettlement(context({ deps, body }));
    const second = await postCardSettlement(context({ deps, body }));
    const third = await postCardSettlement(context({ deps, body }));
    expect([second, third]).toEqual([first, first]);
    expect(payments()).toHaveLength(1);
  });

  it("still credits once when a retry arrives days later", async () => {
    const { deps, body, payments } = await issued();
    setClock(() => "2026-03-01T00:00:00Z");
    const first = await postCardSettlement(context({ deps, body }));
    deps.state.records.clear(); // what the nightly expiry job does
    setClock(() => "2026-03-09T00:00:00Z");
    expect(await postCardSettlement(context({ deps, body }))).toEqual(first);
    expect(payments()).toHaveLength(1);
  });

  it("acknowledges a retry of the settlement that paid the invoice off", async () => {
    const { deps, body, payments } = await issued();
    const full = { ...body, amount_minor: 4500 };
    await postCardSettlement(context({ deps, body: full }));
    await expect(postCardSettlement(context({ deps, body: full }))).resolves.toMatchObject({
      status: 200,
    });
    expect(payments()).toHaveLength(1);
  });

  it("treats a retry with changed types and extra fields as the same settlement", async () => {
    const { deps, body, payments } = await issued();
    await postCardSettlement(context({ deps, body: { ...body, settlement_id: 9001 } }));
    const retry = {
      ...body,
      settlement_id: "9001",
      amount_minor: "1500",
      currency: "usd",
      attempt: 2,
    };
    await expect(postCardSettlement(context({ deps, body: retry }))).resolves.toMatchObject({
      status: 200,
    });
    expect(payments()).toMatchObject([{ amount_minor: -1500 }]);
  });

  it("records two different settlements separately", async () => {
    const { deps, body, payments } = await issued();
    await postCardSettlement(context({ deps, body }));
    await postCardSettlement(context({ deps, body: { ...body, settlement_id: "stl_78" } }));
    expect(payments()).toHaveLength(2);
  });

  it.each([
    ["amount_minor", "15.00"],
    ["amount_minor", 15.5],
    ["amount_minor", "1e3"],
    ["amount_minor", " 1500"],
    ["amount_minor", -1500],
    ["amount_minor", { value: 1500 }],
    ["amount_minor", "9007199254740993"],
    ["settlement_id", ""],
    ["settlement_id", 2 ** 53],
    ["settlement_id", undefined],
    ["invoice_id", 12],
    ["currency", 840],
  ])("refuses to guess at %s = %j", async (field, value) => {
    const { deps, body, payments } = await issued();
    await expect(
      postCardSettlement(context({ deps, body: { ...body, [field]: value } })),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(payments()).toHaveLength(0);
  });

  it.each([null, "settled", []])("rejects a body of %j", async (body) => {
    await expect(postCardSettlement(context({ body }))).rejects.toMatchObject({ status: 400 });
  });

  it("rejects a settlement id reused for a different amount", async () => {
    const { deps, body, payments } = await issued();
    await postCardSettlement(context({ deps, body }));
    await expect(
      postCardSettlement(context({ deps, body: { ...body, amount_minor: 2000 } })),
    ).rejects.toMatchObject({ code: "idempotency_key_reused" });
    expect(payments()).toHaveLength(1);
  });

  it("does not acknowledge money it could not record, and logs it", async () => {
    const { deps, invoice_id, body, payments } = await issued();
    await postInvoiceVoid(context({ deps, idempotency_key: "void-1", params: { invoice_id } }));
    await expect(postCardSettlement(context({ deps, body }))).rejects.toMatchObject({
      status: 400,
    });
    expect(payments()).toHaveLength(0);
    expect(logs.map((line) => JSON.parse(line))).toContainEqual(
      expect.objectContaining({
        level: "error",
        event: "card_settlement_rejected",
        settlement_id: "stl_77",
        invoice_id,
        code: "invalid_request",
      }),
    );
  });

  it("rejects a caller without credentials", async () => {
    await expect(postCardSettlement(context({ actor_id: "" }))).rejects.toMatchObject({
      status: 401,
    });
  });
});
