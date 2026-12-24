import { respond, type Response } from "../http/respond.js";
import { Status } from "../http/status.js";
import { runIdempotent } from "../idempotency.js";
import { findVisibleInvoice, issueInvoice, parseIssueInvoice, voidInvoice } from "../invoices.js";
import { applyLateFee, dueDate } from "../lateFees.js";
import { parseObject } from "../parse.js";
import { requireActor, type RequestContext } from "./context.js";

export async function getInvoice(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  return ctx.deps.transaction(async (store) => {
    const invoice = await findVisibleInvoice(ctx.params.invoice_id ?? "", ctx, store);
    const balance_minor = await store.sumLedgerMinor(invoice.id);
    const entries = await store.listLedgerEntries(invoice.id);
    const fee = entries.find((entry) => entry.kind === "late_fee");
    const late_fee = fee
      ? { amount_minor: fee.amount_minor, applied_at: fee.created_at, reason: fee.reason }
      : null;
    return respond(Status.Ok, {
      invoice: { ...invoice, due_date: dueDate(invoice), late_fee, balance_minor },
    });
  });
}

export async function postInvoice(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const request = {
    actor_id: ctx.actor_id,
    endpoint: "POST /invoices",
    key: ctx.idempotency_key,
    body: ctx.body,
  };
  return runIdempotent(ctx.deps, request, async (store) => {
    const invoice = await issueInvoice(parseIssueInvoice(ctx.body), ctx, store);
    return respond(Status.Created, { invoice });
  });
}

export async function postInvoiceVoid(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const invoice_id = ctx.params.invoice_id ?? "";
  const request = {
    actor_id: ctx.actor_id,
    endpoint: "POST /invoices/:invoice_id/voids",
    key: ctx.idempotency_key,
    // The id is part of the fingerprint: one key must not replay across invoices.
    body: { invoice_id, body: ctx.body },
  };
  return runIdempotent(ctx.deps, request, async (store) => {
    parseObject(ctx.body ?? {}, []);
    await voidInvoice(invoice_id, ctx, store);
    return respond(Status.NoContent, null);
  });
}

export async function postInvoiceLateFee(ctx: RequestContext): Promise<Response> {
  requireActor(ctx);
  const invoice_id = ctx.params.invoice_id ?? "";
  const request = {
    actor_id: ctx.actor_id,
    endpoint: "POST /invoices/:invoice_id/late-fees",
    key: ctx.idempotency_key,
    // The id is part of the fingerprint: one key must not replay across invoices.
    body: { invoice_id, body: ctx.body },
  };
  return runIdempotent(ctx.deps, request, async (store) => {
    parseObject(ctx.body ?? {}, []);
    const late_fee = await applyLateFee(invoice_id, ctx, store);
    return respond(Status.Created, { late_fee });
  });
}
