import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seed from './data/leads.json';
import type { Lead } from './types';
import { load, reducer } from './store';

const SEED = seed as Lead[];
const KEY = 'broker-crm-demo:v1';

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
  it('starts in the management view with the original data on a first visit', () => {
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

  it('falls back to the original data if the saved data is unreadable', () => {
    store[KEY] = '{not json';
    expect(load()).toEqual({ leads: SEED, viewer: 'all' });
  });
});

describe('reset', () => {
  it('restores the original data and returns to the management view', () => {
    const edited = [{ ...SEED[0], status: 'Signed' as const }, ...SEED.slice(1)];
    expect(reducer({ leads: edited, viewer: 'Marcus Reilly' }, { type: 'reset' })).toEqual({ leads: SEED, viewer: 'all' });
  });
});
