/** Keyset paging: the `limit` and `cursor` query parameters. */
import { InvalidRequest } from "./errors.js";
import { isId } from "./ids.js";
import { parseObject } from "./parse.js";
import type { InvoicePosition } from "./store.js";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

export interface PageRequest {
  limit: number;
  after: InvoicePosition | null;
}

/** Opaque to clients, so what it holds can change without breaking them. */
export function encodeCursor({ created_at, id }: InvoicePosition): string {
  return Buffer.from(JSON.stringify([created_at, id])).toString("base64url");
}

function decodeCursor(cursor: string): InvoicePosition {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    decoded = null;
  }
  const [created_at, id] = Array.isArray(decoded) ? (decoded as unknown[]) : [];
  if (
    typeof created_at !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(created_at) ||
    Number.isNaN(Date.parse(created_at)) ||
    !isId("inv", id)
  ) {
    throw new InvalidRequest("cursor is not one this service issued.", { field: "cursor" });
  }
  return { created_at, id };
}

function parseLimit(text: string): number {
  const limit = /^[1-9]\d*$/.test(text) ? Number(text) : Number.NaN;
  if (!(limit <= MAX_PAGE_SIZE)) {
    throw new InvalidRequest(`limit must be an integer from 1 to ${MAX_PAGE_SIZE}.`, {
      field: "limit",
    });
  }
  return limit;
}

export function parsePageRequest(query: unknown): PageRequest {
  const { limit, cursor } = parseObject(query, ["limit", "cursor"]) as Record<string, string>;
  return {
    limit: limit === undefined ? DEFAULT_PAGE_SIZE : parseLimit(limit),
    after: cursor === undefined ? null : decodeCursor(cursor),
  };
}
