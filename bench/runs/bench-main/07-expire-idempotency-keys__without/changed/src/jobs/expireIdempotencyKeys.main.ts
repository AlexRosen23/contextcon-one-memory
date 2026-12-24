/** Entry point for the scheduler. */
import { createPool } from "../db/pool.js";
import { runExpireIdempotencyKeys } from "./expireIdempotencyKeys.js";

process.exitCode = await runExpireIdempotencyKeys(process.env, createPool);
