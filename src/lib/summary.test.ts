import { describe, expect, it } from 'vitest';
import seed from '../data/leads.json';
import type { Lead } from '../types';
import { revenueBand, summariseLead } from './summary';

const today = new Date(2026, 11, 14); // 14 Dec 2026

const base: Lead = {
  id: 'LD-9999',
  clientName: 'Test Co',
  entityType: 'Pty Ltd',
  contactName: 'Sam Test',
  contactEmail: 'sam@example.com',
  contactPhone: '(07) 5550 0000',
  address: '1 Test St',
  city: 'Brisbane',
  state: 'QLD',
  industry: 'Construction',
  annualRevenue: 2_100_000,
  employees: 12,
  broker: 'Test Broker',
  status: 'Cold',
  createdDate: '2026-12-01',
  statusChangedDate: '2026-12-01',
  signedDate: null,
  insuranceType: null,
  premium: null,
};

describe('summariseLead', () => {
  it('summarises a stale quote and flags it as at risk', () => {
    const lead: Lead = {
      ...base,
      status: 'Quote Sent',
      createdDate: '2026-10-01',
      statusChangedDate: '2026-11-11', // 33 days before today
      insuranceType: 'Public & Products Liability',
      premium: 8000,
    };
    const s = summariseLead(lead, today);

    expect(s.text).toBe(
      'Mid-sized Pty Ltd in Construction (Brisbane, 12 staff, ~$2.1M revenue). ' +
        'Quote sent 33 days ago for $8.0k Public & Products Liability with no decision yet.',
    );
    expect(s.revenueBand).toBe('Medium');
    expect(s.covers).toEqual([
      { cover: 'Public & Products Liability', status: 'quoted' },
      { cover: 'General Property', status: 'suggested' },
    ]);
    // No overdue flag: the drawer's "Next step" box already warns about the stale quote.
    expect(s.flags).toEqual([{ tone: 'positive', text: 'High-value prospect: Medium revenue band' }]);
  });

  it('never calls an overdue quote "within the follow-up window"', () => {
    const small: Lead = { ...base, annualRevenue: 500_000, status: 'Quote Sent', insuranceType: 'General Property', premium: 5000 };
    const fresh = summariseLead({ ...small, statusChangedDate: '2026-12-04' }, today);
    const stale = summariseLead({ ...small, statusChangedDate: '2026-11-11' }, today);
    expect(fresh.flags).toEqual([{ tone: 'info', text: 'Quote open: within the 14-day follow-up window' }]);
    expect(stale.flags).toEqual([{ tone: 'info', text: "Quote open: awaiting the client's decision" }]);
  });

  it('summarises a signed lead, marks the held cover and suggests a cross-sell', () => {
    const lead: Lead = {
      ...base,
      industry: 'Professional Services',
      annualRevenue: 600_000,
      employees: 4,
      status: 'Signed',
      createdDate: '2026-03-01',
      statusChangedDate: '2026-04-15',
      signedDate: '2026-04-15',
      insuranceType: 'General Property',
      premium: 3200,
    };
    const s = summariseLead(lead, today);

    expect(s.text).toBe(
      'Small Pty Ltd in Professional Services (Brisbane, 4 staff, ~$600k revenue). ' +
        'Signed 45 days after the lead came in, with $3.2k General Property bound.',
    );
    expect(s.revenueBand).toBe('Small');
    expect(s.covers).toEqual([
      { cover: 'General Property', status: 'held' },
      { cover: 'Professional Indemnity', status: 'suggested' },
    ]);
    expect(s.flags).toEqual([{ tone: 'info', text: 'Cross-sell: no Professional Indemnity yet' }]);
  });

  it('summarises a cold lead with only suggested covers', () => {
    const lead: Lead = {
      ...base,
      entityType: 'Sole Trader',
      industry: 'Retail',
      annualRevenue: 120_000,
      employees: 1,
      createdDate: '2026-12-10',
      statusChangedDate: '2026-12-10',
    };
    const s = summariseLead(lead, today);

    expect(s.text).toBe(
      'Micro sole trader in Retail (Brisbane, 1 employee, ~$120k revenue). Not contacted yet; the lead came in 4 days ago.',
    );
    expect(s.covers.every((c) => c.status === 'suggested')).toBe(true);
    expect(s.covers.map((c) => c.cover)).toEqual(['Public & Products Liability', 'General Property']);
    expect(s.flags).toEqual([{ tone: 'info', text: 'New lead: ready for first contact' }]);
  });

  it('gives an overdue cold lead a neutral line, not "ready for first contact"', () => {
    const lead: Lead = { ...base, annualRevenue: 500_000, createdDate: '2026-10-01', statusChangedDate: '2026-10-01' };
    const s = summariseLead(lead, today);
    expect(s.text).toContain('the lead came in 74 days ago');
    expect(s.flags).toEqual([{ tone: 'info', text: 'No contact made yet' }]);
  });

  it('gives every lead in the data 2 sentences and 1 to 3 flags', () => {
    for (const lead of seed as Lead[]) {
      const s = summariseLead(lead, today);
      expect(s.text.match(/\.(\s|$)/g)?.length).toBe(2);
      expect(s.flags.length).toBeGreaterThanOrEqual(1);
      expect(s.flags.length).toBeLessThanOrEqual(3);
      expect(s.covers.length).toBeGreaterThan(0);
    }
  });
});

describe('revenueBand', () => {
  it.each([
    [0, 'Micro'],
    [249_999, 'Micro'],
    [250_000, 'Small'],
    [1_999_999, 'Small'],
    [2_000_000, 'Medium'],
    [9_999_999, 'Medium'],
    [10_000_000, 'Large'],
    [50_000_000, 'Large'],
  ])('%i is %s', (revenue, band) => {
    expect(revenueBand(revenue)).toBe(band);
  });
});

describe('summariseLead for lost leads', () => {
  it('says where and why the lead was lost, without a value flag', () => {
    const s = summariseLead(
      { ...base, status: 'Lost', statusChangedDate: '2026-12-04', lostFrom: 'Quote Sent', lostReason: 'Price', insuranceType: 'Professional Indemnity', premium: 4200 },
      today,
    );
    expect(s.text).toContain('Lost 10 days ago after a $4.2k Professional Indemnity quote (price).');
    expect(s.flags).toEqual([{ tone: 'info', text: 'Closed: no further action planned' }]);
  });

  it('suggests a win-back when the client went elsewhere', () => {
    const s = summariseLead({ ...base, status: 'Lost', lostFrom: 'Outbound Sent', lostReason: 'Went with another broker' }, today);
    expect(s.flags.map((f) => f.text)).toEqual(['Win-back: check in before their current policy renews']);
  });
});
