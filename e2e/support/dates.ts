// Dates as YYYY-MM-DD strings, in Sydney (where the associations are), whatever the computer's own time zone.

export const sydneyToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();     // 0 Sunday .. 6 Saturday

/** The next n Saturdays, the first at least two days away (so it is still ahead whatever the clock says). */
export function comingSaturdays(n: number): string[] {
  let d = addDays(sydneyToday(), 2);
  d = addDays(d, (6 - weekday(d) + 7) % 7);
  return Array.from({ length: n }, (_, i) => addDays(d, 7 * i));
}

/** Three Saturdays already played (oldest first), the latest at least 9 days ago, so every match report is past its due date. */
export function pastSaturdays(): string[] {
  let d = addDays(sydneyToday(), -9);
  d = addDays(d, -((weekday(d) - 6 + 7) % 7));
  return [addDays(d, -14), addDays(d, -7), d];
}

/** A date as the app writes it, e.g. "Sat, 13 Dec", found in some text. */
export const DATE_RE = /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Z][a-z]{2}/g;
export const dateIn = (text: string | null | undefined): string | null => (text || '').match(new RegExp(DATE_RE.source))?.[0] ?? null;
