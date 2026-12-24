// Fixture: compliant. The one module allowed to read the system clock.
export function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
