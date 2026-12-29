import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { daysBetween, readDate } from './dates';

describe('daysBetween', () => {
  // Sydney, wherever the tests run, so the daylight saving cases are real ones.
  const before = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = 'Australia/Sydney';
  });
  afterEach(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it('gives the same count all day, not one more after midday', () => {
    for (const [h, m] of [[0, 0], [11, 59], [12, 1], [23, 59]]) {
      expect(daysBetween('2026-11-28', new Date(2026, 11, 29, h, m))).toBe(31);
    }
  });

  it('counts calendar days across daylight saving changes', () => {
    // Clocks go forward on 4 Oct 2026 (a 23-hour day) and back on 5 Apr 2026 (a 25-hour day).
    expect(new Date(2026, 9, 5).getTime() - new Date(2026, 9, 4).getTime()).toBe(23 * 3_600_000);
    for (const h of [0, 13, 23]) {
      expect(daysBetween('2026-10-03', new Date(2026, 9, 5, h))).toBe(2);
      expect(daysBetween('2026-10-04', new Date(2026, 9, 5, h))).toBe(1);
      expect(daysBetween('2026-04-04', new Date(2026, 3, 6, h))).toBe(2);
      expect(daysBetween('2026-04-05', new Date(2026, 3, 6, h))).toBe(1);
    }
  });
});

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
