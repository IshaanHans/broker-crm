import { useState } from 'react';
import { StoreProvider, useStore } from './store';
import { LeadActionsProvider } from './components/LeadActions';
import { BrokerAvatar, Icon } from './components/ui';
import { useRoute } from './lib/router';
import { Dashboard } from './views/Dashboard';
import { Pipeline } from './views/Pipeline';
import { Leads } from './views/Leads';
import { Brokers } from './views/Brokers';

const NAV = [
  { path: '/', label: 'Dashboard', icon: 'dashboard' },
  { path: '/pipeline', label: 'Pipeline', icon: 'pipeline' },
  { path: '/leads', label: 'Leads', icon: 'leads' },
  { path: '/brokers', label: 'Brokers', icon: 'brokers' },
];

export default function App() {
  return (
    <StoreProvider>
      <LeadActionsProvider>
        <Shell />
      </LeadActionsProvider>
    </StoreProvider>
  );
}

function Shell() {
  const route = useRoute();
  const { viewer, brokers, dispatch } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);

  const view =
    route.path === '/pipeline' ? <Pipeline /> : route.path === '/leads' ? <Leads route={route} /> : route.path === '/brokers' ? <Brokers /> : <Dashboard />;

  return (
    <div className="flex min-h-full">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-brand text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-white/10">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="#e9b949" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 17l5-6 4 4 7-9" />
            </svg>
          </span>
          <div>
            <p className="text-sm font-semibold leading-tight">Broker CRM</p>
            <p className="text-[11px] text-white/60">Lead &amp; performance demo</p>
          </div>
        </div>

        <nav className="mt-2 flex-1 space-y-0.5 px-3">
          {NAV.map((n) => {
            const active = route.path === n.path || (n.path === '/' && !NAV.some((x) => x.path === route.path));
            return (
              <a
                key={n.path}
                href={`#${n.path}`}
                onClick={() => setMenuOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? 'bg-white/12 text-white' : 'text-white/70 hover:bg-white/6 hover:text-white'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon name={n.icon} className="size-4.5" />
                {n.label}
              </a>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/10 p-4">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-white/50">Viewing as</span>
            <select
              className="w-full rounded-lg border border-white/15 bg-white/8 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-accent/50 [&>option]:text-ink"
              value={viewer}
              onChange={(e) => dispatch({ type: 'viewer', viewer: e.target.value })}
            >
              <option value="all">Management (all brokers)</option>
              {brokers.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          <button
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-white/60 hover:bg-white/6 hover:text-white"
            onClick={() => {
              if (window.confirm('Reset all leads to the original data? Your changes and notes will be cleared.')) dispatch({ type: 'reset' });
            }}
          >
            <Icon name="reset" className="size-3.5" /> Reset demo data
          </button>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-20 bg-ink/30 lg:hidden" onClick={() => setMenuOpen(false)} />}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-canvas/90 px-4 py-2.5 backdrop-blur lg:hidden">
          <button className="rounded p-1.5 hover:bg-line/60" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Icon name="menu" className="size-5" />
          </button>
          <span className="text-sm font-semibold">Broker CRM</span>
          {viewer === 'all' ? <span className="text-xs text-muted">Management</span> : <BrokerAvatar name={viewer} brokers={brokers} size="sm" />}
        </header>
        {viewer !== 'all' && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-brand-50 px-4 py-2 text-sm text-brand lg:px-8">
            <span className="flex min-w-0 items-center gap-2">
              <BrokerAvatar name={viewer} brokers={brokers} size="sm" />
              <span>
                Showing only <strong>{viewer}</strong>&rsquo;s leads
              </span>
            </span>
            <button className="whitespace-nowrap font-medium hover:underline" onClick={() => dispatch({ type: 'viewer', viewer: 'all' })}>
              Back to management view
            </button>
          </div>
        )}
        <main className="flex-1 px-4 py-6 lg:px-8">{view}</main>
      </div>
    </div>
  );
}


