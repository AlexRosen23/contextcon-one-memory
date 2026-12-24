import { describe, expect, it, vi } from "vitest";
import { canonicalJson, fingerprint, runIdempotent } from "./idempotency.js";
import { memoryDeps } from "./memoryStore.js";

describe("canonicalJson", () => {
  it("orders keys at every depth", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { f: 3, e: 4 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"e":4,"f":3}]},"b":1}',
    );
  });

  it("drops undefined members", () => {
    expect(canonicalJson({ a: undefined, b: "x" })).toBe('{"b":"x"}');
  });
});

describe("fingerprint", () => {
  it("is a sha256 hex digest independent of key order", () => {
    expect(fingerprint({ a: 1, b: 2 })).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint({ a: 1, b: 2 })).toBe(fingerprint({ b: 2, a: 1 }));
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
  });
});

describe("runIdempotent", () => {
  const request = { actor_id: "usr_1", endpoint: "POST /payments", key: "k1", body: { a: 1 } };
  const created = async () => ({ status: 201, body: { ok: true } });

  it("does the work once and replays the stored response", async () => {
    const deps = memoryDeps();
    const work = vi.fn(created);
    const first = await runIdempotent(deps, request, work);
    const second = await runIdempotent(deps, request, work);

    expect(second).toEqual(first);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("rejects a key reused with a different body", async () => {
    const deps = memoryDeps();
    await runIdempotent(deps, request, created);

    await expect(
      runIdempotent(deps, { ...request, body: { a: 2 } }, created),
    ).rejects.toMatchObject({ code: "idempotency_key_reused", status: 409 });
  });

  it("scopes a key to its actor and endpoint", async () => {
    const deps = memoryDeps();
    const work = vi.fn(created);
    await runIdempotent(deps, request, work);
    await runIdempotent(deps, { ...request, actor_id: "usr_2" }, work);
    await runIdempotent(deps, { ...request, endpoint: "POST /invoices" }, work);

    expect(work).toHaveBeenCalledTimes(3);
  });

  it("requires a key", async () => {
    await expect(
      runIdempotent(memoryDeps(), { ...request, key: undefined }, created),
    ).rejects.toMatchObject({ code: "idempotency_key_required" });
  });
});
