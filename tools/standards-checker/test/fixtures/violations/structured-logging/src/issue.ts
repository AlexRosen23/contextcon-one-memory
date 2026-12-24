// EXPECT structured-logging: 4
import { logger } from "./logger";

export function issue(id: string) {
  console.log(`issued invoice ${id}`);
  console.error(id);
  logger.info("issued invoice");
  logger.warn("issued invoice", {
    event: "invoice_issued",
  });
}
