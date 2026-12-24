/** Calendar days as `YYYY-MM-DD` strings, on `*_on` fields. No time of day, no time zone. */
const DAY = /^(2\d{3})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function epochDay(day: string): number {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date) / MS_PER_DAY;
}

export function isDay(value: unknown): value is string {
  const match = typeof value === "string" ? DAY.exec(value) : null;
  if (match === null) {
    return false;
  }
  const [, year, month, date] = match.map(Number) as [number, number, number, number];
  // Day 0 of the next month is the last day of this one.
  const lastDate = (Date.UTC(year, month, 0) - Date.UTC(year, month - 1, 0)) / MS_PER_DAY;
  return month >= 1 && month <= 12 && date >= 1 && date <= lastDate;
}

/** Whole days from `from_on` up to, but not including, `to_on`. */
export function daysBetween(from_on: string, to_on: string): number {
  return epochDay(to_on) - epochDay(from_on);
}

export function previousDay(day: string): string {
  return new Date((epochDay(day) - 1) * MS_PER_DAY).toISOString().slice(0, 10);
}
