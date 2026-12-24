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

/** Whether `iso` (`YYYY-MM-DDTHH:MM:SSZ`) names a real instant: 30 February does not. */
export function isCalendarInstant(iso: string): boolean {
  const value = new Date(iso);
  return !Number.isNaN(value.getTime()) && toIsoSeconds(value) === iso;
}
