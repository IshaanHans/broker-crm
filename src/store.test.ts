import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import original from './data/leads.json';
import type { Lead } from './types';
import { load, reducer, sampleLeads } from './store';

const SEED = sampleLeads();
const KEY = 'broker-crm-demo:v2';

// Vitest runs in Node, which has no localStorage: give each test a fresh in-memory one.
let store: Record<string, string>;
beforeEach(() => {
  store = {};
  (globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => void (store[k] = v),
  };
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('load', () => {
  it('starts in the management view with the sample data on a first visit', () => {
    expect(load()).toEqual({ leads: SEED, viewer: 'all' });
  });

  it('restores saved lead changes but always opens in the management view', () => {
    const edited = [{ ...SEED[0], broker: 'Daniel Costa' }, ...SEED.slice(1)];
    // Data saved by the earlier version also stored the viewer: it must be ignored.
    store[KEY] = JSON.stringify({ leads: edited, viewer: 'Daniel Costa' });
    const state = load();
    expect(state.viewer).toBe('all');
    expect(state.leads[0].broker).toBe('Daniel Costa');
  });

  it('falls back to the sample data if the saved data is unreadable', () => {
    store[KEY] = '{not json';
    expect(load()).toEqual({ leads: SEED, viewer: 'all' });
  });

  it('ignores changes saved against the old data', () => {
    store['broker-crm-demo:v1'] = JSON.stringify({ leads: original });
    expect(load()).toEqual({ leads: SEED, viewer: 'all' });
  });
});

describe('reset', () => {
  it('restores the sample data and returns to the management view', () => {
    const edited = [{ ...SEED[0], status: 'Signed' as const }, ...SEED.slice(1)];
    expect(reducer({ leads: edited, viewer: 'Marcus Reilly' }, { type: 'reset' })).toEqual({ leads: SEED, viewer: 'all' });
  });
});

describe('replace', () => {
  it('swaps in imported leads, brokers and all, and shows the management view', () => {
    const imported = original as Lead[];
    expect(reducer({ leads: SEED, viewer: 'Chloe Tan' }, { type: 'replace', leads: imported })).toEqual({ leads: imported, viewer: 'all' });
  });
});

describe('lost leads', () => {
  const state = () => ({ leads: SEED, viewer: 'all' as const });
  const quote = SEED.find((l) => l.status === 'Quote Sent')!;
  const signed = SEED.find((l) => l.status === 'Signed')!;
  const find = (s: { leads: Lead[] }, id: string) => s.leads.find((l) => l.id === id)!;

  it('records the stage and reason when a lead is lost, and clears them when reopened', () => {
    const lost = reducer(state(), { type: 'move', id: quote.id, status: 'Lost', lostReason: 'Price' });
    expect(find(lost, quote.id)).toMatchObject({ status: 'Lost', lostFrom: 'Quote Sent', lostReason: 'Price', premium: quote.premium });
    expect(find(lost, quote.id).activity?.[0].text).toBe('Marked as lost at Quote Sent: Price');

    const reopened = find(reducer(lost, { type: 'move', id: quote.id, status: 'Outbound Sent' }), quote.id);
    expect(reopened.status).toBe('Outbound Sent');
    expect(reopened).not.toHaveProperty('lostFrom');
    expect(reopened).not.toHaveProperty('lostReason');
    expect(reopened.activity?.[0].text).toBe('Reopened at Outbound Sent');
  });

  it('never marks a signed lead as lost', () => {
    const s = state();
    expect(reducer(s, { type: 'move', id: signed.id, status: 'Lost', lostReason: 'Price' }).leads).toEqual(s.leads);
  });
});
