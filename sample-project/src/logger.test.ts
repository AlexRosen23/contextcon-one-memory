import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { logger, resetLogSink, setLogSink } from "./logger.js";

describe("logger", () => {
  let lines: string[] = [];

  beforeEach(() => {
    lines = [];
    setLogSink((line) => lines.push(line));
  });
  afterEach(() => resetLogSink());

  it("writes one JSON line per call with the required fields", () => {
    logger.info("issued invoice", {
      event: "invoice_issued",
      request_id: "req_1",
      actor_id: "system",
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]?.endsWith("\n")).toBe(true);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "info",
      message: "issued invoice",
      event: "invoice_issued",
      request_id: "req_1",
      actor_id: "system",
    });
  });

  it("records the level of each method", () => {
    logger.debug("d", { event: "probe", request_id: "req_1", actor_id: "system" });
    logger.warn("w", { event: "probe", request_id: "req_1", actor_id: "system" });
    logger.error("e", { event: "probe", request_id: "req_1", actor_id: "system" });

    expect(lines.map((line) => JSON.parse(line).level)).toEqual(["debug", "warn", "error"]);
  });

  it("redacts sensitive keys at every depth", () => {
    logger.info("received request", {
      event: "request_received",
      request_id: "req_1",
      actor_id: "system",
      card_number: "secret-1",
      cvv: "secret-2",
      customer_email: "secret-3",
      headers: [{ Authorization: "secret-4", "Idempotency-Key": "secret-5" }],
      customer_id: "kept",
    });

    expect(lines[0]).not.toContain("secret-");
    expect(lines[0]).toContain("[redacted]");
    expect(lines[0]).toContain("kept");
  });
});
