import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetLogSink, setLogSink } from "../logger.js";
import { MIGRATIONS_DIR, listMigrations, migrate, parseMigration } from "./migrate.js";

describe("parseMigration", () => {
  it("splits the up and down sections", () => {
    expect(parseMigration("-- +up\nCREATE TABLE a ();\n\n-- +down\nDROP TABLE a;\n")).toEqual({
      up: "CREATE TABLE a ();",
      down: "DROP TABLE a;",
    });
  });

  it("rejects missing, reversed or empty sections", () => {
    expect(() => parseMigration("-- +up\nSELECT 1;")).toThrow("marker");
    expect(() => parseMigration("-- +down\nSELECT 1;\n-- +up\nSELECT 2;")).toThrow("marker");
    expect(() => parseMigration("-- +up\nSELECT 1;\n-- +down\n-- none\n")).toThrow("contain SQL");
  });
});

describe("listMigrations", () => {
  it("lists the real migrations in order", async () => {
    const names = await listMigrations(MIGRATIONS_DIR);

    expect(names).toHaveLength(8);
    expect(names[0]).toBe("0001_create_marinas.sql");
    expect(names[6]).toBe("0007_add_ledger_reversal_link.sql");
    expect(names[7]).toBe("0008_add_bounced_cheque.sql");
    expect(names[5]).toBe("0006_add_invoice_voided_at.sql");
  });

  it("finds both sections in every real migration", async () => {
    for (const name of await listMigrations(MIGRATIONS_DIR)) {
      const text = await readFile(join(MIGRATIONS_DIR, name), "utf8");
      expect(() => parseMigration(text)).not.toThrow();
    }
  });
});

describe("migrate", () => {
  beforeEach(() => setLogSink(() => {}));
  afterEach(() => resetLogSink());

  it("applies only what is not yet recorded", async () => {
    const statements: string[] = [];
    const db = {
      query: async (text: string) => {
        statements.push(text);
        const done = text.startsWith("SELECT name") ? [{ name: "0001_create_marinas.sql" }] : [];
        return { rows: done };
      },
    };

    const applied = await migrate(db);

    expect(applied).toHaveLength(7);
    expect(applied[0]).toBe("0002_create_berths.sql");
    expect(statements.filter((text) => text.startsWith("INSERT"))).toHaveLength(7);
  });
});
