import { AppError, InternalError } from "../errors.js";
import { respond, type Response } from "./respond.js";

/** The one place an error body is built (STD-002). Unexpected failures leak nothing. */
export function renderError(err: unknown): Response {
  const known = err instanceof AppError ? err : new InternalError("Something went wrong.");
  const response = respond(known.status, {
    error: {
      code: known.code,
      message: known.message,
      ...(known.details === undefined ? {} : { details: known.details }),
    },
  });
  return known.headers === undefined ? response : { ...response, headers: known.headers };
}
