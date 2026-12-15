import { describe, expect, it } from 'vitest';
import seed from '../data/leads.json';
import type { Lead } from '../types';
import { brokerStats, daysBetween, funnel, isStale, monthly, summarise } from './metrics';

const leads = seed as Lead[];
const today = new Date(2026, 11, 14); // 14 Dec 2026

const lead = (over: Partial<Lead>): Lead => ({ ...leads[0], ...over });

describe('summarise', () => {
  const s = summarise(leads, today);

  it('counts every lead once across the stages', () => {
    expect(s.total).toBe(120);
    expect(Object.values(s.byStage).reduce((a, b) => a + b, 0)).toBe(120);
    expect(s.byStage).toEqual({ Cold: 18, 'Outbound Sent': 17, 'Quote Sent': 22, Signed: 31, Lost: 32 });
    expect(s.open).toBe(57);
  });

  it('separates bound premium (signed) from open pipeline (quoted)', () => {
    const signed = leads.filter((l) => l.status === 'Signed').reduce((a, l) => a + (l.premium ?? 0), 0);
    const quoted = leads.filter((l) => l.status === 'Quote Sent').reduce((a, l) => a + (l.premium ?? 0), 0);
    expect(s.boundPremium).toBeCloseTo(signed);
    expect(s.openPipeline).toBeCloseTo(quoted);
  });

  it('computes conversion and quote win rates', () => {
    expect(s.conversionRate).toBeCloseTo(31 / 120);
    // 31 signed of 63 quoted: 31 signed + 22 open quotes + 10 lost after a quote
    expect(s.quoteWinRate).toBeCloseTo(31 / 63);
  });

  it('handles an empty list without dividing by zero', () => {
    const e = summarise([], today);
    expect(e.conversionRate).toBe(0);
    expect(e.quoteWinRate).toBeNull();
    expect(e.avgDaysToSign).toBeNull();
  });
});

describe('stale leads', () => {
  it('flags an open quote after 14 days but never a signed lead', () => {
    expect(isStale(lead({ status: 'Quote Sent', statusChangedDate: '2026-11-29' }), today)).toBe(true);
    expect(isStale(lead({ status: 'Quote Sent', statusChangedDate: '2026-12-01' }), today)).toBe(false);
    expect(isStale(lead({ status: 'Signed', statusChangedDate: '2026-01-01' }), today)).toBe(false);
  });

  it('never flags a lost lead', () => {
    expect(isStale(lead({ status: 'Lost', statusChangedDate: '2026-01-01', lostFrom: 'Quote Sent' }), today)).toBe(false);
  });
});

describe('lost leads', () => {
  const mixed = [
    lead({ status: 'Signed' }),
    lead({ status: 'Quote Sent' }),
    lead({ status: 'Lost', lostFrom: 'Quote Sent' }),
    lead({ status: 'Lost', lostFrom: 'Cold' }),
    lead({ status: 'Lost', lostFrom: null }), // e.g. imported without a stage: counts as lost at Cold
  ];

  it('count a quote lost against the win rate, but not leads lost before a quote', () => {
    const m = summarise(mixed, today);
    expect(m.quoteWinRate).toBeCloseTo(1 / 3);
    expect(m.lost).toBe(3);
    expect(m.open).toBe(1);
  });

  it('count in the funnel up to the stage they were lost at', () => {
    const f = funnel(mixed);
    expect(f.map((r) => r.reached)).toEqual([5, 3, 3, 1]);
    expect(f.map((r) => r.lost)).toEqual([2, 0, 1, 0]);
  });
});

describe('funnel', () => {
  it('treats later stages as having passed earlier ones', () => {
    const f = funnel(leads);
    expect(f.map((r) => r.reached)).toEqual([120, 93, 63, 31]);
    expect(f[0].fromPrevious).toBeNull();
    expect(f[3].fromPrevious).toBeCloseTo(31 / 63);
  });
});

describe('brokerStats', () => {
  it('covers all six brokers and every lead', () => {
    const b = brokerStats(leads, today);
    expect(b).toHaveLength(6);
    expect(b.reduce((a, r) => a + r.total, 0)).toBe(120);
  });
});

describe('monthly', () => {
  it('fills months with no data with zeros', () => {
    const jan = { ...leads[0], createdDate: '2026-01-10', signedDate: null, status: 'Cold' as const };
    const apr = { ...leads[0], createdDate: '2026-04-02', signedDate: null, status: 'Cold' as const };
    const m = monthly([apr, jan]);
    expect(m.map((r) => r.month)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(m.map((r) => r.created)).toEqual([1, 0, 0, 1]);
    expect(m.map((r) => r.signed)).toEqual([0, 0, 0, 0]);
  });

  it('crosses a year boundary', () => {
    const nov = { ...leads[0], createdDate: '2025-11-30', signedDate: null, status: 'Cold' as const };
    const feb = { ...leads[0], createdDate: '2026-02-01', signedDate: null, status: 'Cold' as const };
    expect(monthly([nov, feb]).map((r) => r.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('returns nothing for no leads', () => {
    expect(monthly([])).toEqual([]);
  });

  it('adds up to the totals', () => {
    const m = monthly(leads);
    expect(m.reduce((a, r) => a + r.created, 0)).toBe(120);
    expect(m.reduce((a, r) => a + r.signed, 0)).toBe(31);
  });
});

describe('daysBetween', () => {
  it('is timezone-safe and never negative', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-02-01', '2026-01-01')).toBe(0);
  });
});
