import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "./clock.js";
import { RateLimited } from "./errors.js";
import { createRateLimiter, type RateLimiter } from "./rateLimit.js";

let seconds = 0;

beforeEach(() => {
  seconds = 0;
  setClock(() => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString());
});
afterEach(() => resetClock());

/** The wait the limiter asks for, or null when the request is let through. */
function take(limiter: RateLimiter, actor_id: string): number | null {
  try {
    limiter.consume(actor_id);
    return null;
  } catch (err) {
    if (!(err instanceof RateLimited)) throw err;
    return err.retry_after_seconds;
  }
}

describe("createRateLimiter", () => {
  const limit = { capacity: 3, window_seconds: 60 };

  it("lets an actor spend its allowance, then says how long to wait", () => {
    const limiter = createRateLimiter(limit);

    expect([1, 2, 3].map(() => take(limiter, "usr_1"))).toEqual([null, null, null]);
    expect(take(limiter, "usr_1")).toBe(20);
  });

  it("keeps each actor's allowance separate", () => {
    const limiter = createRateLimiter(limit);
    for (let i = 0; i < 4; i += 1) take(limiter, "usr_partner");

    expect(take(limiter, "usr_marina")).toBeNull();
  });

  it("admits one request once the stated wait has passed, and not before", () => {
    const limiter = createRateLimiter(limit);
    for (let i = 0; i < 3; i += 1) take(limiter, "usr_1");

    seconds = 19;
    expect(take(limiter, "usr_1")).toBe(1);
    seconds = 20;
    expect(take(limiter, "usr_1")).toBeNull();
    expect(take(limiter, "usr_1")).toBe(20);
  });

  it("does not charge for rejected requests", () => {
    const limiter = createRateLimiter(limit);
    for (let i = 0; i < 50; i += 1) take(limiter, "usr_1");

    seconds = 20;
    expect(take(limiter, "usr_1")).toBeNull();
  });

  it("never saves up more than the allowance", () => {
    const limiter = createRateLimiter(limit);
    take(limiter, "usr_1");

    seconds = 3600;
    const results = [1, 2, 3, 4].map(() => take(limiter, "usr_1"));
    expect(results).toEqual([null, null, null, 20]);
  });

  it.each([
    { capacity: 0, window_seconds: 60 },
    { capacity: 1.5, window_seconds: 60 },
    { capacity: 3, window_seconds: 0 },
    { capacity: Number.NaN, window_seconds: 60 },
  ])("refuses a limit that cannot work: %o", (bad) => {
    expect(() => createRateLimiter(bad)).toThrow("Invariant violated");
  });
});
