import { describe, expect, it } from "vitest";
import { InvalidRequest, InvoiceAlreadyPaid } from "../errors.js";
import { renderError } from "./errorMiddleware.js";

describe("renderError", () => {
  it("renders an AppError as the envelope", () => {
    const response = renderError(new InvoiceAlreadyPaid("Paid.", { invoice_id: "inv_8812" }));

    expect(response).toEqual({
      status: 409,
      body: {
        error: {
          code: "invoice_already_paid",
          message: "Paid.",
          details: { invoice_id: "inv_8812" },
        },
      },
    });
  });

  it("omits details when there are none", () => {
    expect(renderError(new InvalidRequest("Bad.")).body).toEqual({
      error: { code: "invalid_request", message: "Bad." },
    });
  });

  it("hides the message of an unexpected failure", () => {
    const response = renderError("connection string leaked");

    expect(response).toEqual({
      status: 500,
      body: { error: { code: "internal_error", message: "Something went wrong." } },
    });
  });
});
