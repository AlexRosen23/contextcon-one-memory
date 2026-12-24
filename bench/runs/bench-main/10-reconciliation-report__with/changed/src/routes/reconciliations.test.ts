import { describe, expect, it } from "vitest";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getReconciliation } from "./reconciliations.js";

function context(overrides: Partial<RequestContext>): RequestContext {
  return {
    request_id: "req_1",
    actor_id: "usr_1",
    marina_ids: ["mar_221"],
    params: { marina_id: "mar_221", month: "2026-03" },
    body: {},
    idempotency_key: undefined,
    deps: memoryDeps(),
    ...overrides,
  };
}

describe("getReconciliation", () => {
  it("returns the report under its own key", async () => {
    await expect(getReconciliation(context({}))).resolves.toEqual({
      status: 200,
      body: {
        reconciliation: {
          marina_id: "mar_221",
          month: "2026-03",
          period_start_at: "2026-03-01T00:00:00Z",
          period_end_at: "2026-04-01T00:00:00Z",
          currencies: [],
        },
      },
    });
  });

  it("rejects a caller without credentials", async () => {
    await expect(getReconciliation(context({ actor_id: "" }))).rejects.toMatchObject({
      status: 401,
    });
  });
});
