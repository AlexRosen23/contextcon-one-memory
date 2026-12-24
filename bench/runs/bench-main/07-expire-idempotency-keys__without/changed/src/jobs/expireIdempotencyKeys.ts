/** Nightly removal of idempotency records past their 24-hour window (ADR-0005). */
import { now } from "../clock.js";
import type { Querier } from "../db/pool.js";
import { deleteExpiredKeys } from "../db/queries/idempotencyKeys.js";
import { logger } from "../logger.js";

const context = { request_id: "expire_idempotency_keys", actor_id: "system" };

function logFailure(error: unknown): void {
  logger.error("idempotency key expiry failed", {
    ...context,
    event: "idempotency_keys_expiry_failed",
    error: error instanceof Error ? error.message : String(error),
  });
}

export async function expireIdempotencyKeys(db: Querier): Promise<number> {
  try {
    const deleted_count = await deleteExpiredKeys(db, now());
    // Not `idempotency_keys_deleted`: the logger redacts field names like that.
    logger.info("expired idempotency keys", {
      ...context,
      event: "idempotency_keys_expired",
      deleted_count,
    });
    return deleted_count;
  } catch (error) {
    logFailure(error);
    throw error;
  }
}

type JobPool = Querier & { end(): Promise<void> };

/** One scheduled run. Resolves to the process exit code. */
export async function runExpireIdempotencyKeys(
  env: Record<string, string | undefined>,
  openPool: (connectionString: string) => JobPool,
): Promise<number> {
  if (!env.DATABASE_URL) {
    logFailure(new Error("DATABASE_URL is not set"));
    return 1;
  }
  const pool = openPool(env.DATABASE_URL);
  try {
    await expireIdempotencyKeys(pool);
    return 0;
  } catch {
    return 1; // already logged
  } finally {
    await pool.end();
  }
}
