export interface Response {
  status: number;
  body: unknown;
  /** The host must send these with the response. */
  headers?: Readonly<Record<string, string>>;
}

export function respond(status: number, body: unknown): Response {
  return { status, body };
}
