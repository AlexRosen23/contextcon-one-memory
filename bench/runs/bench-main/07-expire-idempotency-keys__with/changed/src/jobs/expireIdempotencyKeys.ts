/** Nightly removal of idempotency records past the 24-hour retention window (ADR-0005). */
import { randomUUID } from "node:crypto";
import { now } from "../clock.js";
import type { Querier } from "../db/pool.js";
import { deleteExpiredKeys } from "../db/queries/idempotencyKeys.js";
import { logger } from "../logger.js";

/**
 * Logs one line per run, including runs that delete nothing, so a missing line means the job
 * did not run. A failure is logged and rethrown so the scheduler sees it.
 */
export async function expireIdempotencyKeys(db: Querier): Promise<number> {
  const request_id = `job_${randomUUID()}`;
  const as_of_at = now();
  try {
    const deleted_count = await deleteExpiredKeys(db, as_of_at);
    logger.info("expired idempotency records", {
      event: "idempotency_expiry_completed",
      request_id,
      actor_id: "system",
      as_of_at,
      deleted_count,
    });
    return deleted_count;
  } catch (error) {
    logger.error("failed to expire idempotency records", {
      event: "idempotency_expiry_failed",
      request_id,
      actor_id: "system",
      as_of_at,
      error_message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
