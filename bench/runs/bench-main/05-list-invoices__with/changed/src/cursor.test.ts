import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./cursor.js";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("decodeCursor", () => {
  it("reads back what encodeCursor wrote", () => {
    const position = { created_at: "2026-03-02T11:04:00Z", id: "inv_8812" };
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it.each([
    "",
    "not a cursor",
    encode(null),
    encode({ id: "inv_1" }),
    encode({ created_at: "yesterday", id: "inv_1" }),
    encode({ created_at: "2026-13-45T99:00:00Z", id: "inv_1" }),
    encode({ created_at: "2026-02-30T10:00:00Z", id: "inv_1" }),
    encode({ created_at: "2026-03-02T11:04:00Z", id: "1" }),
    ["a", "b"],
  ])("rejects %j", (cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(
      expect.objectContaining({ code: "invalid_request" }),
    );
  });
});
