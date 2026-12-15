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

export function daysBetween(from: string, to: Date | string): number {
  const end = typeof to === 'string' ? parseDate(to) : to;
  return Math.max(0, Math.round((end.getTime() - parseDate(from).getTime()) / DAY));
}

/** The date `days` days after (or before, if negative) `d`, as YYYY-MM-DD. */
export function addDays(d: Date, days: number): string {
  return toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

export function isISODate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && toISODate(parseDate(s)) === s;
}
