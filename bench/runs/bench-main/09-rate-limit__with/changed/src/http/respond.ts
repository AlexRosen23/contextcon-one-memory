export interface Response {
  status: number;
  body: unknown;
  headers?: Readonly<Record<string, string>>;
}

export function respond(
  status: number,
  body: unknown,
  headers?: Readonly<Record<string, string>>,
): Response {
  return headers === undefined ? { status, body } : { status, body, headers };
}
