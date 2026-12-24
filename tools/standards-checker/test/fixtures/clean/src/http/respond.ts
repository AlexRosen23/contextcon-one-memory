// Fixture: compliant response builder and error middleware.
import { AppError } from "../errors";
import { Status } from "./status";

export function respond(status: Status, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function renderError(error: AppError): Response {
  return respond(error.status, {
    error: { code: error.code, message: error.message, details: error.details },
  });
}

export function notFound(): Response {
  return respond(Status.Conflict, { error: { code: "berth_taken", message: "any words: here", details: {} } });
}
