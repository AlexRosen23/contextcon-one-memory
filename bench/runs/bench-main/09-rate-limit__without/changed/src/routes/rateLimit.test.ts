import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "../clock.js";
import { renderError } from "../http/errorMiddleware.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getInvoice, postInvoice, postInvoiceVoid } from "./invoices.js";
import { postPayment } from "./payments.js";

const lines: string[] = [];

beforeEach(() => {
  lines.length = 0;
  setLogSink((line) => lines.push(line));
  setClock(() => "2026-01-01T00:00:00Z");
});
afterEach(() => {
  resetLogSink();
  resetClock();
});

function context(overrides: Partial<RequestContext>): RequestContext {
  return {
    request_id: "req_1",
    actor_id: "usr_1",
    marina_ids: ["mar_221"],
    params: { invoice_id: "inv_404" },
    body: { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" },
    idempotency_key: "k1",
    deps: memoryDeps(),
    ...overrides,
  };
}

const oneRequest = () => memoryDeps({ capacity: 1, window_seconds: 60 });

describe("rate limiting", () => {
  it.each([
    ["getInvoice", getInvoice],
    ["postInvoice", postInvoice],
    ["postInvoiceVoid", postInvoiceVoid],
    ["postPayment", postPayment],
  ])("applies to %s", async (_name, handler) => {
    const deps = oneRequest();
    await postInvoice(context({ deps, idempotency_key: "first" }));

    await expect(handler(context({ deps }))).rejects.toMatchObject({
      code: "rate_limited",
      status: 429,
    });
  });

  it("tells the client how long to wait, in the header and the envelope", async () => {
    const deps = oneRequest();
    await postInvoice(context({ deps }));
    const error = await getInvoice(context({ deps })).catch((err: unknown) => err);

    expect(renderError(error)).toEqual({
      status: 429,
      headers: { "Retry-After": "60" },
      body: {
        error: {
          code: "rate_limited",
          message: "Too many requests. Retry after 60 seconds.",
          details: { retry_after_seconds: 60 },
        },
      },
    });
  });

  it("leaves the idempotency key unused, so the same request succeeds later", async () => {
    const deps = oneRequest();
    await postInvoice(context({ deps, idempotency_key: "first" }));
    await expect(postInvoice(context({ deps }))).rejects.toMatchObject({ status: 429 });
    expect(deps.state.invoices.size).toBe(1);

    setClock(() => "2026-01-01T00:01:00Z");

    await expect(postInvoice(context({ deps }))).resolves.toMatchObject({ status: 201 });
    expect(deps.state.invoices.size).toBe(2);
  });

  it("does not charge a request without credentials", async () => {
    const deps = oneRequest();

    for (let i = 0; i < 2; i += 1) {
      await expect(getInvoice(context({ deps, actor_id: "" }))).rejects.toMatchObject({
        status: 401,
      });
    }
  });

  it("logs who was turned away", async () => {
    const deps = oneRequest();
    await postInvoice(context({ deps }));
    await getInvoice(context({ deps, request_id: "req_2" })).catch(() => {});

    expect(lines.map((line) => JSON.parse(line) as unknown)).toContainEqual(
      expect.objectContaining({
        level: "warn",
        event: "rate_limit.rejected",
        request_id: "req_2",
        actor_id: "usr_1",
        retry_after_seconds: 60,
      }),
    );
  });
});
