import { describe, expect, it, vi } from "vitest";
import { deleteExpiredKeys } from "./idempotencyKeys.js";

describe("deleteExpiredKeys", () => {
  it("deletes rows 24 hours old or older and returns only their count", async () => {
    const query = vi.fn(async (_text: string, _values?: unknown[]) => ({
      rows: [{ deleted_count: 2 }],
    }));

    await expect(deleteExpiredKeys({ query }, "2026-03-02T02:00:00Z")).resolves.toBe(2);

    const [text, values] = query.mock.calls[0] ?? [];
    expect(text).toContain("created_at <= $1::timestamptz - interval '24 hours'");
    expect(text).toContain("RETURNING 1");
    expect(text).not.toContain("response_body");
    expect(values).toEqual(["2026-03-02T02:00:00Z"]);
  });
});
