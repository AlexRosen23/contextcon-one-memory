// EXPECT error-envelope: 6
import { respond } from "./respond";
import { Status } from "./status";

export const a = () => respond(Status.NotFound, { message: "gone" }); // 2: message, no error
export const b = (res: any) => res.status(400).json({ error: { code: "BAD_INPUT", message: "x" } }); // 1: code
export const c = () => respond(409, { error: { code: "taken", message: "x", details: "berth" } }); // 1: details
export const d = () =>
  new Response(JSON.stringify({ success: false, error: { code: "nope", message: "x" } }), { status: 422 }); // 1

export class BerthTaken extends AppError {
  readonly code = "berth-taken"; // 1
  readonly status = 409;
}
