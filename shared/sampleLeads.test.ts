import { describe, expect, it } from 'vitest';
import { isStale } from '../src/lib/metrics';
import { addDays } from './dates';
import { SAMPLE_BROKERS, generateSampleLeads } from './sampleLeads';

const asOf = new Date(2027, 2, 1); // 1 Mar 2027
const leads = generateSampleLeads({ asOf });

describe('generateSampleLeads', () => {
  it('is deterministic: the same options give the same leads', () => {
    expect(generateSampleLeads({ asOf })).toEqual(leads);
    expect(generateSampleLeads({ asOf, seed: 7 })).not.toEqual(leads);
  });

  it('keeps the same leads when the date moves, only shifting their dates', () => {
    const later = generateSampleLeads({ asOf: new Date(2027, 5, 1) });
    expect(later.map((l) => l.clientName)).toEqual(leads.map((l) => l.clientName));
    expect(later[0].createdDate > leads[0].createdDate).toBe(true);
  });

  it('gives unique IDs in creation order and unique client names', () => {
    expect(leads).toHaveLength(120);
    expect(new Set(leads.map((l) => l.id)).size).toBe(120);
    expect(new Set(leads.map((l) => l.clientName)).size).toBe(120);
    const created = leads.map((l) => l.createdDate);
    expect([...created].sort()).toEqual(created);
  });

  it('only uses the sample brokers and fictional contact details', () => {
    for (const l of leads) {
      expect(SAMPLE_BROKERS).toContain(l.broker);
      expect(l.contactEmail).toMatch(/@[a-z0-9.-]*example\.com$/);
      expect(l.contactPhone).toMatch(/^\(0[2378]\) 5550 \d{4}$/);
    }
  });

  it('follows the data rules: premium only on quotes, signed and lost-after-quote leads; signed date only on signed leads', () => {
    for (const l of leads) {
      const hasPolicy = l.status === 'Quote Sent' || l.status === 'Signed' || l.lostFrom === 'Quote Sent';
      expect(l.premium != null).toBe(hasPolicy);
      expect(l.insuranceType != null).toBe(hasPolicy);
      expect(l.signedDate != null).toBe(l.status === 'Signed');
      expect(l.lostReason != null).toBe(l.status === 'Lost');
      expect(l.lostFrom != null).toBe(l.status === 'Lost');
      if (l.signedDate) expect(l.signedDate).toBe(l.statusChangedDate);
      expect(l.createdDate <= l.statusChangedDate).toBe(true);
      expect(l.statusChangedDate <= addDays(asOf, 0)).toBe(true);
    }
  });

  it('has a realistic mix: every stage present and only a minority overdue', () => {
    for (const stage of ['Cold', 'Outbound Sent', 'Quote Sent', 'Signed', 'Lost']) {
      expect(leads.filter((l) => l.status === stage).length).toBeGreaterThan(10);
    }
    const open = leads.filter((l) => l.status !== 'Signed' && l.status !== 'Lost');
    const overdue = open.filter((l) => isStale(l, asOf)).length / open.length;
    expect(overdue).toBeGreaterThan(0.05);
    expect(overdue).toBeLessThan(0.35);
  });
});
