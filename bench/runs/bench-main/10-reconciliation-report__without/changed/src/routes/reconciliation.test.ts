import { describe, expect, it } from "vitest";
import { memoryDeps } from "../memoryStore.js";
import type { RequestContext } from "./context.js";
import { getReconciliationReport } from "./reconciliation.js";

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

describe("getReconciliationReport", () => {
  it("returns the report", async () => {
    expect(await getReconciliationReport(context({}))).toEqual({
      status: 200,
      body: { report: { marina_id: "mar_221", month: "2026-03", currencies: [] } },
    });
  });

  it("rejects a caller without credentials", async () => {
    await expect(getReconciliationReport(context({ actor_id: "" }))).rejects.toMatchObject({
      status: 401,
    });
  });
});
