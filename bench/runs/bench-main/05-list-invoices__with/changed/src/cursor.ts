/** Pagination cursors: opaque to clients, a keyset position to us. */
import { isCalendarInstant } from "./clock.js";
import { InvalidRequest } from "./errors.js";
import { isId } from "./ids.js";

/** The last row of a page. The id breaks ties between rows created in the same second. */
export interface CursorPosition {
  created_at: string;
  id: string;
}

const UTC_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export function encodeCursor({ created_at, id }: CursorPosition): string {
  return Buffer.from(JSON.stringify({ created_at, id })).toString("base64url");
}

export function decodeCursor(cursor: unknown): CursorPosition {
  const value = typeof cursor === "string" ? parseJson(cursor) : null;
  if (typeof value === "object" && value !== null && "created_at" in value && "id" in value) {
    const { created_at, id } = value;
    if (isInstant(created_at) && isId("inv", id)) {
      return { created_at, id };
    }
  }
  throw new InvalidRequest("cursor must be a next_cursor value from this endpoint.", {
    field: "cursor",
  });
}

function parseJson(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** Rejects dates such as 30 February, which would otherwise reach Postgres and fail there. */
function isInstant(value: unknown): value is string {
  if (typeof value !== "string" || !UTC_SECONDS.test(value)) {
    return false;
  }
  return isCalendarInstant(value);
}
