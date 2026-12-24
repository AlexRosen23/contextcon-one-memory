import { randomUUID } from "node:crypto";

export type IdPrefix = "inv" | "pay" | "led" | "mar" | "brt" | "trf";

export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`;
}

export function isId(prefix: IdPrefix, value: unknown): value is string {
  return typeof value === "string" && new RegExp(`^${prefix}_[A-Za-z0-9]+$`).test(value);
}
