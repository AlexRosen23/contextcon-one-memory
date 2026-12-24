// Fixture: compliant. The one module allowed to construct a bare Error.
export abstract class AppError extends Error {
  abstract readonly code: string;
  abstract readonly status: number;
  constructor(message: string, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export class InvoiceAlreadyPaid extends AppError {
  readonly code = "invoice_already_paid";
  readonly status = 409;
}

export function invariant(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
