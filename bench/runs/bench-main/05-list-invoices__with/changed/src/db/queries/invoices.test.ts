import { describe, expect, it } from "vitest";
import { selectInvoicePage } from "./invoices.js";

function recorder() {
  const calls: { text: string; values: unknown[] | undefined }[] = [];
  const db = {
    query: async (text: string, values?: unknown[]) => {
      calls.push({ text, values });
      return { rows: [] };
    },
  };
  return { calls, db };
}

describe("selectInvoicePage", () => {
  it("orders newest first and never uses OFFSET", async () => {
    const { calls, db } = recorder();

    await selectInvoicePage(db, "mar_221", null, 51);

    expect(calls[0]?.text).toContain("ORDER BY i.created_at DESC, i.id DESC");
    expect(calls[0]?.text).not.toMatch(/OFFSET/i);
    expect(calls[0]?.values).toEqual(["mar_221", 51]);
  });

  it("seeks past the cursor position", async () => {
    const { calls, db } = recorder();

    await selectInvoicePage(db, "mar_221", { created_at: "2026-03-02T11:04:00Z", id: "inv_1" }, 51);

    expect(calls[0]?.text).toContain("(i.created_at, i.id) < ($3, $4)");
    expect(calls[0]?.values).toEqual(["mar_221", 51, "2026-03-02T11:04:00Z", "inv_1"]);
  });
});
