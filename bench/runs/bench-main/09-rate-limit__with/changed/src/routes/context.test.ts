import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "../clock.js";
import { renderError } from "../http/errorMiddleware.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { memoryDeps } from "../memoryStore.js";
import { requireActor, type RequestContext } from "./context.js";
import { getInvoice, postInvoice } from "./invoices.js";

let lines: string[] = [];

beforeEach(() => {
  lines = [];
  setLogSink((line) => lines.push(line));
  setClock(() => "2026-03-02T11:00:00Z");
});
afterEach(() => {
  resetLogSink();
  resetClock();
});

const onePerMinute = { max_requests: 1, window_seconds: 60 };

function context(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    request_id: "req_1",
    actor_id: "usr_partner",
    marina_ids: ["mar_221"],
    params: {},
    body: {},
    idempotency_key: "k1",
    deps: memoryDeps(onePerMinute),
    ...overrides,
  };
}

describe("requireActor", () => {
  it("turns away an actor over its allowance with a 429 and a wait", () => {
    const ctx = context();
    requireActor(ctx);

    let thrown: unknown;
    try {
      requireActor(ctx);
    } catch (err) {
      thrown = err;
    }

    expect(renderError(thrown)).toEqual({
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
    expect(lines.map((line) => JSON.parse(line))).toMatchObject([
      { event: "request_rate_limited", request_id: "req_1", actor_id: "usr_partner" },
    ]);
  });

  it("leaves other actors unaffected", () => {
    const ctx = context();
    requireActor(ctx);

    expect(() => requireActor({ ...ctx, actor_id: "usr_marina" })).not.toThrow();
  });

  it("does not meter requests that have no credentials", () => {
    const ctx = context({ actor_id: "" });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(() => requireActor(ctx)).toThrow("Credentials");
    }
  });

  it("shares one allowance across endpoints, and a refused POST leaves no trace", async () => {
    const deps = memoryDeps(onePerMinute);
    await expect(
      getInvoice(context({ deps, params: { invoice_id: "inv_404" } })),
    ).rejects.toMatchObject({ code: "not_found" });

    const body = { marina_id: "mar_221", berth_id: "brt_19", amount_minor: 4500, currency: "USD" };
    await expect(postInvoice(context({ deps, body }))).rejects.toMatchObject({
      code: "rate_limited",
    });
    expect(deps.state.invoices.size).toBe(0);
    expect(deps.state.records.size).toBe(0);
  });
});
