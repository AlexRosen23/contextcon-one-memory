/** The hand-written migration runner (ADR-0004, STD-005). */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { now } from "../clock.js";
import { invariant } from "../errors.js";
import { logger } from "../logger.js";
import { queryRows, type Querier } from "./pool.js";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations", import.meta.url));

const FILE_NAME = /^\d{4}_[a-z]+(_[a-z0-9]+)+\.sql$/;

export interface Migration {
  up: string;
  down: string;
}

/** Splits a file into its `-- +up` and `-- +down` sections. */
export function parseMigration(text: string): Migration {
  const parts = text.split(/^-- \+(up|down)[ \t]*\r?$/m);
  const [, first, up = "", second, down = ""] = parts;
  invariant(
    parts.length === 5 && first === "up" && second === "down",
    "a migration needs one +up marker followed by one +down marker",
  );
  const hasSql = (section: string) => section.replace(/--.*$/gm, "").trim() !== "";
  invariant(hasSql(up) && hasSql(down), "both migration sections must contain SQL");
  return { up: up.trim(), down: down.trim() };
}

/** Migration file names in the order they apply. The sequence must be dense. */
export async function listMigrations(dir: string): Promise<string[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  names.forEach((name, index) => {
    invariant(FILE_NAME.test(name), `bad migration name ${name}`);
    invariant(Number(name.slice(0, 4)) === index + 1, `gap or reuse in sequence at ${name}`);
  });
  return names;
}

/**
 * Applies pending migrations in one transaction. `db` must be a single connection, such as
 * the one `withTransaction` supplies.
 */
export async function migrate(db: Querier, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL
     )`,
  );
  // Two deploys starting together must not both apply the same file.
  await db.query("LOCK TABLE schema_migrations IN EXCLUSIVE MODE");
  const rows = await queryRows<{ name: string }>(db, "SELECT name FROM schema_migrations");
  const applied = new Set(rows.map((row) => row.name));
  const pending = (await listMigrations(dir)).filter((name) => !applied.has(name));

  for (const name of pending) {
    const { up } = parseMigration(await readFile(join(dir, name), "utf8"));
    await db.query(up);
    await db.query("INSERT INTO schema_migrations (name, applied_at) VALUES ($1, $2)", [
      name,
      now(),
    ]);
    logger.info("applied migration", {
      event: "migration_applied",
      request_id: "migrate",
      actor_id: "system",
      migration: name,
    });
  }
  return pending;
}
