export interface Response {
  status: number;
  body: unknown;
}

export function respond(status: number, body: unknown): Response {
  return { status, body };
}
