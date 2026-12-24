// Fixture: compliant transport.
export interface LogFields {
  event: string;
  request_id: string;
  actor_id: string;
  [key: string]: unknown;
}

export const logger = {
  info(message: string, fields: LogFields): void {
    process.stdout.write(`${JSON.stringify({ message, ...fields })}\n`);
  },
};
