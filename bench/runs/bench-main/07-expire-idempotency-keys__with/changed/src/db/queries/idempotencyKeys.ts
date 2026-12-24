/** Records live for 24 hours (ADR-0005). */
import { invariant } from "../../errors.js";
import type { IdempotencyScope } from "../../store.js";
import { queryRows, type IdempotencyRow, type Querier } from "../pool.js";

export async function lockScope(db: Querier, scope: IdempotencyScope): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    JSON.stringify([scope.actor_id, scope.endpoint, scope.key]),
  ]);
}

export async function selectIdempotencyKey(
  db: Querier,
  scope: IdempotencyScope,
  as_of_at: string,
): Promise<IdempotencyRow | null> {
  const rows = await queryRows<IdempotencyRow>(
    db,
    `SELECT key, actor_id, endpoint, request_fingerprint, response_status, response_body,
            created_at
       FROM idempotency_keys
      WHERE actor_id = $1 AND endpoint = $2 AND key = $3
        AND created_at > $4::timestamptz - interval '24 hours'`,
    [scope.actor_id, scope.endpoint, scope.key, as_of_at],
  );
  return rows[0] ?? null;
}

/** Overwrites only an expired record that the nightly job has not yet removed. */
export async function upsertIdempotencyKey(db: Querier, record: IdempotencyRow): Promise<void> {
  await db.query(
    `INSERT INTO idempotency_keys
       (key, actor_id, endpoint, request_fingerprint, response_status, response_body, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (actor_id, endpoint, key) DO UPDATE
       SET request_fingerprint = excluded.request_fingerprint,
           response_status = excluded.response_status,
           response_body = excluded.response_body,
           created_at = excluded.created_at`,
    [
      record.key,
      record.actor_id,
      record.endpoint,
      record.request_fingerprint,
      record.response_status,
      JSON.stringify(record.response_body),
      record.created_at,
    ],
  );
}

/** Run nightly. Returns how many rows went; the rows themselves are never read back. */
export async function deleteExpiredKeys(db: Querier, as_of_at: string): Promise<number> {
  const rows = await queryRows<{ deleted_count: number }>(
    db,
    `WITH deleted AS (
       DELETE FROM idempotency_keys
        WHERE created_at <= $1::timestamptz - interval '24 hours'
       RETURNING 1
     )
     SELECT count(*)::int AS deleted_count FROM deleted`,
    [as_of_at],
  );
  const [row] = rows;
  invariant(row !== undefined, "a count query returns one row");
  return row.deleted_count;
}
