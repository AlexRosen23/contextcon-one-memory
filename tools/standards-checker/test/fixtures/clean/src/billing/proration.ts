// Fixture: compliant. Words that look like violations live only in strings, templates and regexes.
export const HELP = "never use any, console.log or new Date() here: throw new Error('x')";
export const PATTERN = /["'`]res\.json\(/;
export const note = (n: number): string => `any: ${n} of ${`Date.now() ${n}`} // not a comment`;
/** Mentions @ts-ignore in the middle of a sentence; many users may see any of this. */
export const grace_period_days = 14;
export const timeout_ms = 5000;
