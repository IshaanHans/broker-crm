const DAY = 86_400_000;

/** Parse a YYYY-MM-DD string as a local date (avoids UTC off-by-one). */
export function parseDate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Whole calendar days from one date to another, never negative. The time of day in `to` is ignored,
 * so the count is the same all day; rounding only absorbs the hour gained or lost to daylight saving.
 */
export function daysBetween(from: string, to: Date | string): number {
  const end = parseDate(typeof to === 'string' ? to : toISODate(to));
  return Math.max(0, Math.round((end.getTime() - parseDate(from).getTime()) / DAY));
}

/** The date `days` days after (or before, if negative) `d`, as YYYY-MM-DD. */
export function addDays(d: Date, days: number): string {
  return toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

export function isISODate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && toISODate(parseDate(s)) === s;
}

/**
 * Reads a date typed in a spreadsheet as YYYY-MM-DD, or day first as in Australia: 15/01/2026,
 * 5/1/2026, 15-01-2026 or 15.01.2026. A time after it (as in "15/01/2026 0:00") is ignored.
 * Returns null for anything else, including dates that don't exist (31/02/2026) and two-digit
 * years, which would mean guessing the century.
 */
export function readDate(text: string): string | null {
  const s = text.trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([ap]m)?(Z|[+-]\d{2}:?\d{2})?$/i, '');
  const pad = (n: string) => n.padStart(2, '0');
  let iso: string | null = null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) iso = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/);
  if (m) iso = `${m[4]}-${pad(m[3])}-${pad(m[1])}`;
  return iso && isISODate(iso) ? iso : null;
}
