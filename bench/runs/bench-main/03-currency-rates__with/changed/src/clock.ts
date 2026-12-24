/** The only module that reads the system clock (STD-009). */

export type Clock = () => string;

function toIsoSeconds(value: Date): string {
  return value.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const systemClock: Clock = () => toIsoSeconds(new Date());

let activeClock: Clock = systemClock;

/** The current instant as UTC ISO-8601 with a `Z`. */
export function now(): string {
  return activeClock();
}

export function setClock(clock: Clock): void {
  activeClock = clock;
}

export function resetClock(): void {
  activeClock = systemClock;
}

/** Converts Postgres `timestamptz` text, such as `2026-03-02 11:04:00+00`, to UTC ISO-8601. */
export function toUtcIso(postgresText: string): string {
  const iso = postgresText.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  return toIsoSeconds(new Date(iso));
}

/** True for a real day written as `YYYY-MM-DD`, so 30 February is rejected. */
export function isCalendarDay(value: string): boolean {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed) && toIsoSeconds(new Date(parsed)).slice(0, 10) === value;
}
