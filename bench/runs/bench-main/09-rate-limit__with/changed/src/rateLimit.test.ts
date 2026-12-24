import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { createRateLimiter } from "./rateLimit.js";

let current = "2026-03-02T11:00:00Z";

beforeEach(() => {
  current = "2026-03-02T11:00:00Z";
  setClock(() => current);
});
afterEach(() => resetClock());

const policy = { max_requests: 3, window_seconds: 60 };

function drain(limiter: ReturnType<typeof createRateLimiter>, actor_id: string): number[] {
  return [1, 2, 3].map(() => limiter.take(actor_id));
}

describe("createRateLimiter", () => {
  it("admits the allowance, then says how long to wait", () => {
    const limiter = createRateLimiter(policy);

    expect(drain(limiter, "usr_1")).toEqual([0, 0, 0]);
    expect(limiter.take("usr_1")).toBe(20);
  });

  it("gives each actor its own allowance", () => {
    const limiter = createRateLimiter(policy);
    drain(limiter, "usr_1");

    expect(limiter.take("usr_2")).toBe(0);
  });

  it("admits a request once the stated wait has passed", () => {
    const limiter = createRateLimiter(policy);
    drain(limiter, "usr_1");

    current = "2026-03-02T11:00:19Z";
    expect(limiter.take("usr_1")).toBe(1);
    current = "2026-03-02T11:00:20Z";
    expect(limiter.take("usr_1")).toBe(0);
  });

  it("never banks more than one allowance while idle", () => {
    const limiter = createRateLimiter(policy);
    drain(limiter, "usr_1");

    current = "2026-03-02T12:00:00Z";
    expect(drain(limiter, "usr_1")).toEqual([0, 0, 0]);
    expect(limiter.take("usr_1")).toBe(20);
  });

  it("does not charge or refund when the clock steps backwards", () => {
    const limiter = createRateLimiter(policy);
    limiter.take("usr_1");

    current = "2026-03-02T10:00:00Z";
    expect([limiter.take("usr_1"), limiter.take("usr_1")]).toEqual([0, 0]);
    expect(limiter.take("usr_1")).toBe(20);
  });

  it.each([
    [0, 60],
    [1.5, 60],
    [3, 0],
  ])("refuses a policy of %s requests per %s seconds", (max_requests, window_seconds) => {
    expect(() => createRateLimiter({ max_requests, window_seconds })).toThrow("Invariant");
  });
});
