import { now } from "./clock.js";

export interface LogFields {
  event: string;
  request_id: string;
  actor_id: string;
  [key: string]: unknown;
}

export type LogSink = (line: string) => void;
export type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEY = /card|cvv|authorization|idempotency[-_]?key|email/i;

const stdoutSink: LogSink = (line) => {
  process.stdout.write(line);
};

let activeSink: LogSink = stdoutSink;

export function setLogSink(sink: LogSink): void {
  activeSink = sink;
}

export function resetLogSink(): void {
  activeSink = stdoutSink;
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redact);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      SENSITIVE_KEY.test(key) ? "[redacted]" : redact(inner),
    ]),
  );
}

function write(level: LogLevel, message: string, fields: LogFields): void {
  const safeFields = redact(fields) as Record<string, unknown>;
  activeSink(`${JSON.stringify({ ...safeFields, level, message, logged_at: now() })}\n`);
}

export const logger = {
  debug: (message: string, fields: LogFields): void => write("debug", message, fields),
  info: (message: string, fields: LogFields): void => write("info", message, fields),
  warn: (message: string, fields: LogFields): void => write("warn", message, fields),
  error: (message: string, fields: LogFields): void => write("error", message, fields),
};
