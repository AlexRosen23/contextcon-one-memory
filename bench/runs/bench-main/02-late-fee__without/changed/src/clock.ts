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

/** The UTC calendar date (`YYYY-MM-DD`) a number of days after an instant's UTC date. */
export function utcDateAfter(instant: string, days: number): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Converts Postgres `timestamptz` text, such as `2026-03-02 11:04:00+00`, to UTC ISO-8601. */
export function toUtcIso(postgresText: string): string {
  const iso = postgresText.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  return toIsoSeconds(new Date(iso));
}
