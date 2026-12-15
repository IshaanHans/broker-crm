import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import original from '../src/data/leads.json';
import type { Lead } from './types';
import { leadsToCsv, parseCsv, parseLeadsCsv } from './csv';
import { generateSampleLeads } from './sampleLeads';

const HEADER = 'Lead ID,Client Name,Broker Name,Lead Status,Date Created';

describe('parseCsv', () => {
  it('handles quoted cells, doubled quotes, commas, CRLF and a byte-order mark', () => {
    expect(parseCsv('﻿a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
  });

  it('ignores blank lines', () => {
    expect(parseCsv('a,b\n\n1,2\n\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('parseLeadsCsv', () => {
  it('imports the example file exactly as the app has it', () => {
    const text = readFileSync(new URL('../data/leads.csv', import.meta.url), 'utf8');
    const { leads, errors } = parseLeadsCsv(text);
    expect(errors).toEqual([]);
    expect(leads).toEqual(original as Lead[]);
  });

  it('round-trips: an export imports back unchanged', () => {
    const leads = generateSampleLeads({ asOf: new Date(2027, 0, 1) });
    leads[0] = { ...leads[0], clientName: 'Smith, Jones & "Partners" Pty Ltd' };
    expect(parseLeadsCsv(leadsToCsv(leads))).toEqual({ leads, errors: [] });
  });

  it('skips bad rows with a reason, and keeps the good ones', () => {
    const text = [
      HEADER,
      'LD-1,Good Co,Ava,Cold,2027-01-05',
      'LD-2,Bad Stage Co,Ava,Won,2027-01-05',
      'LD-3,Bad Date Co,Ava,Cold,31/02/2027',
      'LD-1,Duplicate Co,Ava,Cold,2027-01-05',
      'LD-4,Unsigned Co,Ava,Signed,2027-01-05',
    ].join('\n');
    const { leads, errors } = parseLeadsCsv(text);
    expect(leads.map((l) => l.id)).toEqual(['LD-1']);
    expect(errors).toEqual([
      "Row 3: Lead Status 'Won' is not one of Cold, Outbound Sent, Quote Sent, Signed, Lost.",
      "Row 4: Date Created '31/02/2027' is not a date: use DD/MM/YYYY or YYYY-MM-DD.",
      'Row 5: Lead ID LD-1 appears more than once.',
      'Row 6: a Signed lead needs a Signed Date.',
    ]);
  });

  it('reads Australian day-first dates, as typed in a spreadsheet', () => {
    const header = 'Lead ID,Client Name,Broker Name,Lead Status,Date Created,Status Changed Date,Signed Date,Premium (AUD)';
    const { leads, errors } = parseLeadsCsv(`${header}\nLD-1,Day First Co,Ava,Signed,5/1/2026,15/01/2026 0:00,15.01.2026,900\n`);
    expect(errors).toEqual([]);
    expect(leads[0]).toMatchObject({ createdDate: '2026-01-05', statusChangedDate: '2026-01-15', signedDate: '2026-01-15' });
  });

  it('fills optional columns with defaults and accepts headers in any order or case', () => {
    const { leads, errors } = parseLeadsCsv('date created,lead status,broker name,client name,lead id\n2027-01-05,Cold,Ava,Solo Co,LD-9\n');
    expect(errors).toEqual([]);
    expect(leads[0]).toMatchObject({ id: 'LD-9', statusChangedDate: '2027-01-05', annualRevenue: 0, premium: null, insuranceType: null });
  });

  it('reads the lost stage and reason, and checks the stage', () => {
    const { leads, errors } = parseLeadsCsv(
      [
        `${HEADER},Lost From Stage,Lost Reason`,
        'LD-1,Lost Co,Ava,Lost,2027-01-05,Quote Sent,Price',
        'LD-2,Old File Co,Ava,Lost,2027-01-05,,',
        'LD-3,Odd Co,Ava,Lost,2027-01-05,Signed,Price',
        'LD-4,Open Co,Ava,Cold,2027-01-05,,',
      ].join('\n'),
    );
    expect(leads.map((l) => [l.id, l.lostFrom, l.lostReason])).toEqual([
      ['LD-1', 'Quote Sent', 'Price'],
      ['LD-2', null, null],
      ['LD-4', undefined, undefined],
    ]);
    expect(errors).toEqual(["Row 4: Lost From Stage 'Signed' is not one of Cold, Outbound Sent, Quote Sent."]);
  });

  it('explains a file with missing columns or no content', () => {
    expect(parseLeadsCsv('Client Name,City\nA,B\n').errors).toEqual(['Missing columns: Lead ID, Broker Name, Lead Status, Date Created.']);
    expect(parseLeadsCsv('').errors).toEqual(['The file is empty.']);
  });
});
