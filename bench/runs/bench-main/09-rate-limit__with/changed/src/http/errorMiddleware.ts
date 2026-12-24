import { AppError, InternalError, RateLimited } from "../errors.js";
import { respond, type Response } from "./respond.js";

function headersFor(error: AppError): Record<string, string> | undefined {
  return error instanceof RateLimited
    ? { "Retry-After": String(error.details?.retry_after_seconds) }
    : undefined;
}

/** The one place an error body is built (STD-002). Unexpected failures leak nothing. */
export function renderError(err: unknown): Response {
  const known = err instanceof AppError ? err : new InternalError("Something went wrong.");
  const body = {
    error: {
      code: known.code,
      message: known.message,
      ...(known.details === undefined ? {} : { details: known.details }),
    },
  };
  return respond(known.status, body, headersFor(known));
}
