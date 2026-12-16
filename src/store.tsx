import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { parseLeadsCsv } from '../shared/csv';
import { generateSampleLeads } from '../shared/sampleLeads';
import { toISODate } from './lib/metrics';
import { createApi, type Api } from './lib/api';
import type { Auth } from './lib/auth';
import { moveLead, newLead, nextLeadId, reassignLead, type ChangeResult, type MoveInput, type NewLeadInput } from '../shared/leadOps';
import type { Activity, Lead, Viewer } from './types';
import type { AiAnswerResult, AiEmailResult, AiSummaryResult } from '../server/ai/service';

/**
 * Where the leads live:
 * - local (default, and the GitHub Pages demo): in this browser's localStorage.
 * - api: on the server at VITE_API_URL (`npm run dev:api`), shared by everyone using it.
 * Components don't need to know which: they call the same store actions either way.
 */
export const API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined;

// v2: the sample data changed, so changes saved against the old data are not loaded.
const STORAGE_KEY = 'broker-crm-demo:v2';

/** The demo's sample leads, dated relative to today so they never go stale. */
export const sampleLeads = () => generateSampleLeads({ asOf: new Date() });

interface State {
  leads: Lead[];
  viewer: Viewer;
}

type Action =
  | ({ type: 'move'; id: string } & MoveInput)
  | { type: 'reassign'; id: string; broker: string }
  | { type: 'note'; id: string; text: string }
  | { type: 'add'; lead: Lead }
  | { type: 'replace'; leads: Lead[] }
  /** The server's copy of every lead; keeps the current viewer. */
  | { type: 'sync'; leads: Lead[] }
  /** The server's saved copy of one lead replaces the optimistic one (or is added if new). */
  | { type: 'upsert'; lead: Lead }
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
    case 'reassign':
      return apply(action.id, (l) => reassignLead(l, action.broker));
    case 'note':
      return patch(action.id, (l) => ({ ...l, activity: log(l, 'note', action.text) }));
    case 'add':
      return { ...state, leads: [{ ...action.lead, activity: log(action.lead, 'created', 'Lead created') }, ...state.leads] };
    case 'replace':
      // An imported file replaces every lead; the management view shows all of them.
      return { leads: action.leads, viewer: 'all' };
    case 'sync':
      return { ...state, leads: action.leads };
    case 'upsert':
      return state.leads.some((l) => l.id === action.lead.id)
        ? patch(action.lead.id, () => action.lead)
        : { ...state, leads: [action.lead, ...state.leads] };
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

export type SyncStatus = { mode: 'local' } | { mode: 'api'; state: 'loading' | 'ready' | 'error'; error?: string };

/** The signed-in user (API mode), as the server sees them. */
export type Me = Awaited<ReturnType<Api['me']['query']>>;
export type AppUser = Awaited<ReturnType<Api['users']['list']['query']>>[number];

/** What the current user may do. The server enforces the same rules; this only hides what would be refused. */
export interface Permissions {
  reassign: boolean;
  importLeads: boolean;
  reset: boolean;
  manageUsers: boolean;
  /** False for a broker: they always see their own leads. */
  switchView: boolean;
}

const EVERYTHING: Permissions = { reassign: true, importLeads: true, reset: true, manageUsers: false, switchView: true };

function permissionsFor(me: Me | null, api: boolean): Permissions {
  if (!api) return EVERYTHING; // the browser-only demo: one person, their own browser
  const manager = me?.role === 'manager';
  return { reassign: manager, importLeads: manager, reset: manager, manageUsers: manager, switchView: me?.role !== 'broker' };
}

interface Store extends State {
  brokers: string[];
  /** Leads visible to the current viewer (all for management, own leads for a broker). */
  visibleLeads: Lead[];
  today: Date;
  sync: SyncStatus;
  /** The last change the server refused or couldn't save, shown to the user. */
  notice: string | null;
  dismissNotice: () => void;
  setViewer: (viewer: Viewer) => void;
  move: (id: string, input: MoveInput) => void;
  reassign: (id: string, broker: string) => void;
  addNote: (id: string, text: string) => void;
  createLead: (input: NewLeadInput) => Promise<Lead>;
  /** Replaces every lead with those in a CSV file; nothing changes if no row is usable. */
  importCsv: (csv: string) => Promise<{ imported: number; errors: string[] }>;
  reset: () => Promise<void>;
  /** API mode: load the leads from the server again. */
  reload: () => Promise<void>;
  /** API mode: who is signed in (null until loaded, and in the browser-only demo). */
  me: Me | null;
  can: Permissions;
  /** API mode with sign-in: signs out of this app. */
  signOut: (() => Promise<void>) | null;
  /** Managers: everyone who has signed in, and changing their roles. */
  users: {
    list: () => Promise<AppUser[]>;
    setRole: (id: string, role: AppUser['role'], broker?: string) => Promise<Omit<AppUser, 'createdAt'>>;
  } | null;
  /** API mode only (null in the browser-only demo): AI features, run on the server. */
  ai: {
    saved: (id: string) => Promise<AiSummaryResult>;
    generate: (id: string) => Promise<AiSummaryResult>;
    draftEmail: (id: string) => Promise<AiEmailResult>;
    /** broker: answer from that broker's leads only (their view); null for the whole team. */
    ask: (question: string, broker: string | null) => Promise<AiAnswerResult>;
  } | null;
}

const Ctx = createContext<Store | null>(null);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function StoreProvider({ children, apiUrl = API_URL, auth = null }: { children: ReactNode; apiUrl?: string; auth?: Auth | null }) {
  const api = useRef<Api | null>(apiUrl ? createApi(apiUrl, auth?.getToken) : null).current;
  const [me, setMe] = useState<Me | null>(null);
  // In API mode the leads come from the server, so start empty and load them.
  const [state, dispatch] = useReducer(reducer, undefined, (): State => (api ? { leads: [], viewer: 'all' } : load()));
  const [sync, setSync] = useState<SyncStatus>(api ? { mode: 'api', state: 'loading' } : { mode: 'local' });
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!api) return;
    try {
      const [who, leads] = await Promise.all([api.me.query(), api.leads.list.query()]);
      setMe(who);
      dispatch({ type: 'sync', leads });
      // A broker always works in their own view.
      if (who.role === 'broker' && who.broker) dispatch({ type: 'viewer', viewer: who.broker });
      setSync({ mode: 'api', state: 'ready' });
    } catch (e) {
      // Signed out on the server (e.g. the session ended): sign in again rather than show an error.
      if (auth && e instanceof Error && 'data' in e && (e as { data?: { code?: string } }).data?.code === 'UNAUTHORIZED') {
        await auth.signIn();
        return;
      }
      setSync({ mode: 'api', state: 'error', error: message(e) });
    }
  }, [api, auth]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (api) return; // the server keeps the data
    try {
      // Only lead changes are saved; "Viewing as" resets on every visit.
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ leads: state.leads }));
    } catch {
      /* ignore quota / private mode */
    }
  }, [api, state.leads]);

  /**
   * Shows a change straight away, then saves it on the server and swaps in the saved copy.
   * If the server refuses, the leads are reloaded so the screen matches what was saved.
   */
  const save = useCallback(
    (optimistic: Action, call: (api: Api) => Promise<Lead>) => {
      dispatch(optimistic);
      if (!api) return;
      call(api).then(
        (lead) => dispatch({ type: 'upsert', lead }),
        (e) => {
          setNotice(`Couldn't save that change: ${message(e)}`);
          void reload();
        },
      );
    },
    [api, reload],
  );

  const value = useMemo<Store>(() => {
    const brokers = [...new Set(state.leads.map((l) => l.broker))].sort();
    const can = permissionsFor(me, !!api);
    return {
      ...state,
      me,
      can,
      signOut: auth ? auth.signOut : null,
      users:
        api && can.manageUsers
          ? {
              list: () => api.users.list.query(),
              setRole: (id, role, broker) =>
                api.users.setRole.mutate(role === 'broker' ? { id, role, broker: broker ?? '' } : { id, role }),
            }
          : null,
      brokers,
      visibleLeads: state.viewer === 'all' ? state.leads : state.leads.filter((l) => l.broker === state.viewer),
      today: new Date(),
      sync,
      notice,
      dismissNotice: () => setNotice(null),
      setViewer: (viewer) => {
        if (can.switchView) dispatch({ type: 'viewer', viewer });
      },
      move: (id, input) => save({ type: 'move', id, ...input }, (a) => a.leads.move.mutate({ id, ...input } as Parameters<Api['leads']['move']['mutate']>[0])),
      reassign: (id, broker) => save({ type: 'reassign', id, broker }, (a) => a.leads.reassign.mutate({ id, broker })),
      addNote: (id, text) => save({ type: 'note', id, text }, (a) => a.leads.addNote.mutate({ id, text })),
      createLead: async (input) => {
        if (api) {
          // The server picks the ID, so wait for it before showing the lead.
          const lead = await api.leads.create.mutate(input as Parameters<Api['leads']['create']['mutate']>[0]);
          dispatch({ type: 'upsert', lead });
          return lead;
        }
        const lead = newLead(input, nextLeadId(state.leads.map((l) => l.id)), toISODate(new Date()));
        dispatch({ type: 'add', lead });
        return lead;
      },
      importCsv: async (csv) => {
        if (api) {
          const result = await api.leads.importCsv.mutate({ csv });
          await reload();
          if (result.imported) dispatch({ type: 'viewer', viewer: 'all' });
          return result;
        }
        const { leads, errors } = parseLeadsCsv(csv);
        if (leads.length) dispatch({ type: 'replace', leads });
        return { imported: leads.length, errors };
      },
      reset: async () => {
        if (api) {
          await api.leads.reset.mutate();
          await reload();
          dispatch({ type: 'viewer', viewer: 'all' });
          return;
        }
        dispatch({ type: 'reset' });
      },
      reload,
      ai: api
        ? {
            saved: (id) => api.ai.summary.query({ id }),
            generate: (id) => api.ai.generateSummary.mutate({ id }),
            draftEmail: (id) => api.ai.draftEmail.mutate({ id }),
            ask: (question, broker) => api.ai.ask.mutate({ question, broker }),
          }
        : null,
    };
  }, [state, sync, notice, api, save, reload, me, auth]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
