import { useEffect, useState } from 'react';
import { API_URL, StoreProvider, useStore } from './store';
import type { Auth } from './lib/auth';
import { authConfigFromEnv } from './lib/authConfig';
import { SignIn } from './views/SignIn';
import { Users } from './views/Users';
import { LeadActionsProvider } from './components/LeadActions';
import { BrokerAvatar, Icon, PrivacyLink } from './components/ui';
import { useRoute } from './lib/router';
import { useTheme, type ThemeChoice } from './lib/theme';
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
const USERS_NAV = { path: '/users', label: 'Users', icon: 'users' };

const ROLE_LABEL = { manager: 'Manager', broker: 'Broker', visitor: 'Visitor' } as const;

/** API builds with sign-in settings ask people to sign in; other builds open straight away. */
const AUTH_CONFIG = API_URL ? authConfigFromEnv() : null;

const THEMES: { value: ThemeChoice; label: string; icon: string; title: string }[] = [
  { value: 'light', label: 'Light', icon: 'sun', title: 'Light theme' },
  { value: 'dark', label: 'Dark', icon: 'moon', title: 'Dark theme' },
  { value: 'system', label: 'Auto', icon: 'monitor', title: "Follow this device's setting" },
];

export default function App() {
  return AUTH_CONFIG ? <AuthGate /> : <AppWithData auth={null} />;
}

function AppWithData({ auth }: { auth: Auth | null }) {
  return (
    <StoreProvider auth={auth}>
      <LeadActionsProvider>
        <Shell />
      </LeadActionsProvider>
    </StoreProvider>
  );
}

/** Finishes or starts sign-in before the app loads any data. */
function AuthGate() {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Loaded only when needed: the browser-only demo never downloads the sign-in library.
    import('./lib/auth')
      .then(({ startAuth }) => startAuth(AUTH_CONFIG!))
      .then(setAuth, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (error) return <SignIn error={error} onSignIn={() => window.location.reload()} />;
  if (!auth) return <p className="py-24 text-center text-sm text-muted">Signing in…</p>;
  if (!auth.account) return <SignIn onSignIn={auth.signIn} />;
  return <AppWithData auth={auth} />;
}

function Shell() {
  const route = useRoute();
  const { viewer, brokers, setViewer, reset, sync, reload, notice, dismissNotice, me, can, signOut } = useStore();
  const nav = can.manageUsers ? [...NAV, USERS_NAV] : NAV;
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useTheme();

  const view =
    route.path === '/pipeline' ? (
      <Pipeline />
    ) : route.path === '/leads' ? (
      <Leads route={route} />
    ) : route.path === '/brokers' ? (
      <Brokers />
    ) : route.path === '/users' && can.manageUsers ? (
      <Users />
    ) : (
      <Dashboard />
    );

  return (
    <div className="flex min-h-full">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-sidebar text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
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
          {nav.map((n) => {
            const active = route.path === n.path || (n.path === '/' && !nav.some((x) => x.path === route.path));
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
          {me && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white/8 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" title={me.displayName}>{me.displayName}</p>
                <p className="text-[11px] text-white/60">
                  {ROLE_LABEL[me.role]}
                  {me.role === 'broker' && me.broker ? ` · ${me.broker}` : ''}
                </p>
              </div>
              {signOut && (
                <button className="shrink-0 rounded px-1.5 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white" onClick={() => void signOut()}>
                  Sign out
                </button>
              )}
            </div>
          )}
          {can.switchView && (
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-white/50">Viewing as</span>
            <select
              className="w-full rounded-lg border border-white/15 bg-white/8 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-accent/50 [&>option]:text-ink"
              value={viewer}
              onChange={(e) => setViewer(e.target.value)}
            >
              <option value="all">Management (all)</option>
              {brokers.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          )}
          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-white/50" id="theme-label">
              Theme
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/8 p-1" role="radiogroup" aria-labelledby="theme-label">
              {THEMES.map((t) => (
                <button
                  key={t.value}
                  role="radio"
                  aria-checked={theme === t.value}
                  onClick={() => setTheme(t.value)}
                  title={t.title}
                  className={`flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition ${
                    theme === t.value ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Icon name={t.icon} className="size-3.5" /> {t.label}
                </button>
              ))}
            </div>
          </div>
          {can.reset && (
          <button
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-white/60 hover:bg-white/6 hover:text-white"
            onClick={() => {
              const where = sync.mode === 'api' ? 'on the server, for everyone' : 'in this browser';
              if (window.confirm(`Reset all leads to a fresh sample ${where}? Changes and notes will be cleared.`)) {
                reset().catch((e) => window.alert(`Reset failed: ${e instanceof Error ? e.message : e}`));
              }
            }}
          >
            <Icon name="reset" className="size-3.5" /> Reset demo data
          </button>
          )}
          <p className="px-2 text-[11px] text-white/40" title={sync.mode === 'api' ? 'Leads are saved on the API server' : 'Leads are saved in this browser only'}>
            {sync.mode === 'api' ? 'Connected to the API' : 'Saved in this browser'}
          </p>
          <p className="px-2 text-[11px] text-white/40">
            Demo with fictional data. Don&rsquo;t enter real personal information.{' '}
            {me?.dailyReset && <>The leads reset every night (Sydney time).{' '}</>}
            <PrivacyLink className="underline hover:text-white">Privacy</PrivacyLink>
          </p>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-20 bg-shade/40 lg:hidden" onClick={() => setMenuOpen(false)} />}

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
            {can.switchView && (
              <button className="whitespace-nowrap font-medium hover:underline" onClick={() => setViewer('all')}>
                Back to management view
              </button>
            )}
          </div>
        )}
        <main className="flex-1 px-4 py-6 lg:px-8">
          {sync.mode === 'api' && sync.state === 'loading' ? (
            <p className="py-24 text-center text-sm text-muted">Loading leads…</p>
          ) : sync.mode === 'api' && sync.state === 'error' ? (
            <div className="mx-auto max-w-md py-24 text-center">
              <p className="font-semibold">Couldn&rsquo;t load the leads</p>
              <p className="mt-1 text-sm text-muted">The API didn&rsquo;t respond: {sync.error}</p>
              <button className="btn btn-primary mt-4" onClick={() => void reload()}>
                Try again
              </button>
            </div>
          ) : (
            view
          )}
        </main>
        {notice && (
          <div role="alert" className="animate-fade-in fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded-lg border border-alert/30 bg-panel p-3 text-sm shadow-lg">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-alert" />
            <p className="flex-1">{notice}</p>
            <button onClick={dismissNotice} className="rounded p-0.5 text-muted hover:text-ink" aria-label="Dismiss">
              <Icon name="x" className="size-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}


