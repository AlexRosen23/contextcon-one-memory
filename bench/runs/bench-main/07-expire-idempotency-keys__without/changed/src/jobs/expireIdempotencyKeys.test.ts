import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetClock, setClock } from "../clock.js";
import type { Querier } from "../db/pool.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { expireIdempotencyKeys, runExpireIdempotencyKeys } from "./expireIdempotencyKeys.js";

let lines: Record<string, unknown>[] = [];

beforeEach(() => {
  lines = [];
  setLogSink((line) => lines.push(JSON.parse(line)));
  setClock(() => "2026-03-02T02:00:00Z");
});
afterEach(() => {
  resetLogSink();
  resetClock();
});

function fakeDb(deleted: number) {
  const calls: { text: string; values: unknown[] | undefined }[] = [];
  const db: Querier = {
    query: async (text, values) => {
      calls.push({ text, values });
      return { rows: [{ deleted }] };
    },
  };
  return { db, calls };
}

const failingDb: Querier = {
  query: async () => {
    throw new Error("connection refused");
  },
};

describe("expireIdempotencyKeys", () => {
  it("deletes records 24 hours old or older, as of now", async () => {
    const { db, calls } = fakeDb(3);

    await expireIdempotencyKeys(db);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.text).toContain("DELETE FROM idempotency_keys");
    expect(calls[0]?.text).toContain("created_at <= $1::timestamptz - interval '24 hours'");
    expect(calls[0]?.values).toEqual(["2026-03-02T02:00:00Z"]);
  });

  it("logs how many records it deleted", async () => {
    await expect(expireIdempotencyKeys(fakeDb(3).db)).resolves.toBe(3);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "info",
      event: "idempotency_keys_expired",
      actor_id: "system",
      deleted_count: 3,
    });
  });

  it("logs a run that found nothing to delete", async () => {
    await expireIdempotencyKeys(fakeDb(0).db);

    expect(lines[0]).toMatchObject({ event: "idempotency_keys_expired", deleted_count: 0 });
  });

  it("logs a failed run and rethrows", async () => {
    await expect(expireIdempotencyKeys(failingDb)).rejects.toThrow("connection refused");

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "error",
      event: "idempotency_keys_expiry_failed",
      error: "connection refused",
    });
  });
});

describe("runExpireIdempotencyKeys", () => {
  function fakePool(db: Querier) {
    const state = { ended: false, url: "" };
    const open = (url: string) => {
      state.url = url;
      return {
        query: db.query,
        end: async () => {
          state.ended = true;
        },
      };
    };
    return { state, open };
  }
  const env = { DATABASE_URL: "postgres://db/berthwise" };

  it("exits 0 and closes the pool after a successful run", async () => {
    const { state, open } = fakePool(fakeDb(2).db);

    await expect(runExpireIdempotencyKeys(env, open)).resolves.toBe(0);
    expect(state).toEqual({ ended: true, url: "postgres://db/berthwise" });
  });

  it("exits 1 and closes the pool when the delete fails", async () => {
    const { state, open } = fakePool(failingDb);

    await expect(runExpireIdempotencyKeys(env, open)).resolves.toBe(1);
    expect(state.ended).toBe(true);
  });

  it("exits 1 and says why when DATABASE_URL is not set", async () => {
    const { state, open } = fakePool(fakeDb(0).db);

    await expect(runExpireIdempotencyKeys({}, open)).resolves.toBe(1);
    expect(state.url).toBe("");
    expect(lines[0]).toMatchObject({
      level: "error",
      event: "idempotency_keys_expiry_failed",
      error: "DATABASE_URL is not set",
    });
  });
});
