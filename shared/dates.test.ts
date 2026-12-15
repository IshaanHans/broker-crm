import { describe, expect, it } from 'vitest';
import { readDate } from './dates';

describe('readDate', () => {
  it.each([
    ['2026-01-15', '2026-01-15'],
    ['2026-1-5', '2026-01-05'],
    ['15/01/2026', '2026-01-15'],
    ['5/1/2026', '2026-01-05'], // day first: 5 January, not 1 May
    ['15-01-2026', '2026-01-15'],
    ['15.01.2026', '2026-01-15'],
    ['29/02/2028', '2028-02-29'], // a leap year
    [' 15/01/2026 ', '2026-01-15'],
    ['15/01/2026 0:00', '2026-01-15'], // Excel's CSV export of a date-time cell
    ['15/01/2026 9:30 am', '2026-01-15'],
    ['2026-01-15T00:00:00Z', '2026-01-15'],
  ])('reads %j as %s', (text, iso) => {
    expect(readDate(text)).toBe(iso);
  });

  it.each([
    ['31/02/2026', "a day that doesn't exist"],
    ['29/02/2027', 'not a leap year'],
    ['13/13/2026', 'month 13'],
    ['15/01/26', 'a two-digit year'],
    ['15/01-2026', 'mixed separators'],
    ['01/15/2026', 'a US month-first date'],
    ['15 Jan 2026', 'a month name'],
    ['46037', 'an Excel serial number as text'],
    ['', 'nothing'],
  ])('rejects %j (%s)', (text) => {
    expect(readDate(text)).toBeNull();
  });
});
