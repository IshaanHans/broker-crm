import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { generateSampleLeads } from '../shared/sampleLeads';
import { toISODate } from './lib/metrics';
import { moveLead, nextLeadId, reassignLead, type ChangeResult } from '../shared/leadOps';
import type { Activity, Lead, Stage, Viewer } from './types';

// v2: the sample data changed, so changes saved against the old data are not loaded.
const STORAGE_KEY = 'broker-crm-demo:v2';

/** The demo's sample leads, dated relative to today so they never go stale. */
export const sampleLeads = () => generateSampleLeads({ asOf: new Date() });

interface State {
  leads: Lead[];
  viewer: Viewer;
}

type Action =
  | { type: 'move'; id: string; status: Stage; insuranceType?: string | null; premium?: number | null; lostReason?: string }
  | { type: 'update'; id: string; changes: Partial<Lead> }
  | { type: 'reassign'; id: string; broker: string }
  | { type: 'note'; id: string; text: string }
  | { type: 'add'; lead: Lead }
  | { type: 'replace'; leads: Lead[] }
  | { type: 'viewer'; viewer: Viewer }
  | { type: 'reset' };

const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();
const log = (lead: Lead, kind: Activity['kind'], text: string): Activity[] => [
  { id: uid(), date: now(), kind, text },
  ...(lead.activity ?? []),
];

export function reducer(state: State, action: Action): State {
  const patch = (id: string, fn: (l: Lead) => Lead): State => ({
    ...state,
    leads: state.leads.map((l) => (l.id === id ? fn(l) : l)),
  });
  // Apply a shared lead rule. A change the rules refuse (the UI shouldn't offer it) leaves the lead as it was.
  const apply = (id: string, rule: (l: Lead) => ChangeResult): State =>
    patch(id, (l) => {
      const result = rule(l);
      if (!result.ok || !result.change) return l;
      const { lead, activity } = result.change;
      return { ...lead, activity: log(l, activity.kind, activity.text) };
    });

  switch (action.type) {
    case 'move': {
      const { id, type: _type, ...input } = action;
      return apply(id, (l) => moveLead(l, input, toISODate(new Date())));
    }
    case 'update':
      return patch(action.id, (l) => ({ ...l, ...action.changes }));
    case 'reassign':
      return apply(action.id, (l) => reassignLead(l, action.broker));
    case 'note':
      return patch(action.id, (l) => ({ ...l, activity: log(l, 'note', action.text) }));
    case 'add':
      return { ...state, leads: [{ ...action.lead, activity: log(action.lead, 'created', 'Lead created') }, ...state.leads] };
    case 'replace':
      // An imported file replaces every lead; the management view shows all of them.
      return { leads: action.leads, viewer: 'all' };
    case 'viewer':
      return { ...state, viewer: action.viewer };
    case 'reset':
      // Back to the original data and the management view, as on a first visit.
      return { leads: sampleLeads(), viewer: 'all' };
  }
}

/** Saved lead changes are restored, but the app always opens in the management view. */
export function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<State>;
      if (Array.isArray(parsed.leads)) return { leads: parsed.leads, viewer: 'all' };
    }
  } catch {
    /* storage unavailable or corrupt: fall back to the seed data */
  }
  return { leads: sampleLeads(), viewer: 'all' };
}

interface Store extends State {
  dispatch: React.Dispatch<Action>;
  brokers: string[];
  /** Leads visible to the current viewer (all for management, own leads for a broker). */
  visibleLeads: Lead[];
  today: Date;
  nextId: () => string;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load);

  useEffect(() => {
    try {
      // Only lead changes are saved; "Viewing as" resets on every visit.
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ leads: state.leads }));
    } catch {
      /* ignore quota / private mode */
    }
  }, [state.leads]);

  const value = useMemo<Store>(() => {
    const brokers = [...new Set(state.leads.map((l) => l.broker))].sort();
    return {
      ...state,
      dispatch,
      brokers,
      visibleLeads: state.viewer === 'all' ? state.leads : state.leads.filter((l) => l.broker === state.viewer),
      today: new Date(),
      nextId: () => nextLeadId(state.leads.map((l) => l.id)),
    };
  }, [state]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
