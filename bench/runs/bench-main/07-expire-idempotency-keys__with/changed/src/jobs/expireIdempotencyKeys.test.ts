import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetClock, setClock } from "../clock.js";
import { resetLogSink, setLogSink } from "../logger.js";
import { expireIdempotencyKeys } from "./expireIdempotencyKeys.js";

describe("expireIdempotencyKeys", () => {
  let lines: string[] = [];
  const dbDeleting = (deleted_count: number) => ({
    query: vi.fn(async () => ({ rows: [{ deleted_count }] })),
  });

  beforeEach(() => {
    lines = [];
    setLogSink((line) => lines.push(line));
    setClock(() => "2026-03-02T02:00:00Z");
  });
  afterEach(() => {
    resetLogSink();
    resetClock();
  });

  it("deletes as of now and logs how many rows went", async () => {
    const db = dbDeleting(3);

    await expect(expireIdempotencyKeys(db)).resolves.toBe(3);

    expect(db.query).toHaveBeenCalledWith(expect.any(String), ["2026-03-02T02:00:00Z"]);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "info",
      event: "idempotency_expiry_completed",
      request_id: expect.stringMatching(/^job_/),
      actor_id: "system",
      as_of_at: "2026-03-02T02:00:00Z",
      deleted_count: 3,
    });
  });

  it("still logs a run that deletes nothing", async () => {
    await expireIdempotencyKeys(dbDeleting(0));

    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ deleted_count: 0 });
  });

  it("logs a failure and rethrows it", async () => {
    const db = {
      query: async () => {
        throw new Error("connection lost");
      },
    };

    await expect(expireIdempotencyKeys(db)).rejects.toThrow("connection lost");

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      event: "idempotency_expiry_failed",
      actor_id: "system",
      error_message: "connection lost",
    });
  });
});
