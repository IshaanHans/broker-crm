import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import example from '../src/data/leads.json';
import { parseLeadsCsv, readLeadsFile } from './csv';
import type { Lead } from './types';
import { detectFileKind, readXlsx } from './xlsx';

// Test workbooks made with openpyxl. edge-1900.xlsx was then rewritten the way Excel saves files:
// text in a shared list, and cached results next to formulas.
const bytes = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)));

describe('readLeadsFile', () => {
  it('imports the Excel copy of the example file exactly like the CSV', async () => {
    const { csv, sheet } = await readLeadsFile(bytes('../data/leads.xlsx'));
    expect(sheet).toBe('Leads');
    expect(parseLeadsCsv(csv)).toEqual({ leads: example as Lead[], errors: [] });
  });

  it('passes CSV through, judging by contents rather than the file name', async () => {
    const csv = readFileSync(new URL('../data/leads.csv', import.meta.url), 'utf8');
    expect(await readLeadsFile(new TextEncoder().encode(csv))).toEqual({ csv, sheet: null });
  });

  it("drops the byte-order mark Excel adds to 'CSV UTF-8' files", async () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Lead ID,Client Name\n')]);
    expect((await readLeadsFile(withBom)).csv).toBe('Lead ID,Client Name\n');
  });

  it('explains what to do with an old .xls or password-protected workbook', async () => {
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    expect(detectFileKind(xls)).toBe('xls');
    await expect(readLeadsFile(xls)).rejects.toThrow(/older Excel file \(\.xls\).*Save As/);
  });

  it('refuses a zip file that is not a workbook, and a damaged one', async () => {
    // A minimal empty zip: just the end-of-central-directory record.
    const emptyZip = new Uint8Array(22);
    new DataView(emptyZip.buffer).setUint32(0, 0x06054b50, true);
    const notWorkbook = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...emptyZip]);
    await expect(readLeadsFile(notWorkbook)).rejects.toThrow(/not an Excel workbook/);
    await expect(readLeadsFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).rejects.toThrow(/damaged/);
  });
});

describe('readXlsx', () => {
  it('reads cells the way a CSV export would show them', async () => {
    const sheet = await readXlsx(bytes('./fixtures/edge-1900.xlsx'));
    // The first sheet is hidden, so the first visible one is read.
    expect(sheet.name).toBe('Data');
    expect(sheet.rows).toEqual([
      ['Text', 'Number', 'Date', 'Bool', 'Formula'],
      // Escaped characters, a date shown as d/mm/yyyy, a boolean, and a formula's cached 0.30000000000000004
      ['Smith, Jones & "Partners" <Pty> Ltd', '6300', '2026-01-15', 'TRUE', '0.3'],
      // Rich text, a whole number stored as 164000.0, 1 Mar 1900 (after Excel's 1900 leap-year bug), a text formula
      ['Bold and plain', '164000', '1900-03-01', 'FALSE', 'ab'],
      // The blank row is skipped; a missing cell (C6) stays empty
      ['Café ✓ 😀', '0.1', '', '12.5'],
      // A phonetic guide is not part of the value
      ['東京'],
    ]);
  });

  it('reads dates from workbooks using the Mac 1904 date system', async () => {
    const sheet = await readXlsx(bytes('./fixtures/edge-1904.xlsx'));
    expect(sheet.rows).toEqual([['Date'], ['2026-01-15']]);
  });
});
