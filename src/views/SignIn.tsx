import { useState } from 'react';
import { PrivacyLink } from '../components/ui';

const PUBLIC_DEMO = 'https://ishaanhans.github.io/broker-crm/';

/** Shown before sign-in in API builds: what signing in means, and the way in. */
export function SignIn({ onSignIn, error }: { onSignIn: () => Promise<void> | void; error?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-sidebar">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="#e9b949" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 17l5-6 4 4 7-9" />
            </svg>
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Broker CRM</h1>
            <p className="text-xs text-muted">Lead &amp; performance demo, with AI features</p>
          </div>
        </div>

        <p className="mt-5 text-sm">
          Sign in or create an account with your email address. You&rsquo;ll get a one-time code by email: there&rsquo;s no password.
        </p>

        {error && <p className="mt-4 rounded-lg bg-alert-50 p-3 text-sm text-alert">Sign-in couldn&rsquo;t start: {error}</p>}

        <button
          className="btn btn-primary mt-5 w-full justify-center"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            Promise.resolve(onSignIn()).catch(() => setBusy(false));
          }}
        >
          {busy ? 'Opening sign-in…' : 'Sign in or create an account'}
        </button>

        <ul className="mt-6 space-y-2 text-xs text-muted">
          <li>
            <strong className="text-ink">Fictional data only.</strong> Every lead is made up. Don&rsquo;t enter real personal information.
          </li>
          <li>
            <strong className="text-ink">What&rsquo;s kept about you:</strong> your email and name in Microsoft Entra (stored in Australia), so you can sign in, and
            your name and role in this app, visible to its manager.
          </li>
          <li>
            <strong className="text-ink">New accounts are visitors:</strong> you can explore and change the demo leads and try a few AI requests a day, but not
            import, reset or reassign.
          </li>
        </ul>

        <p className="mt-5 text-xs text-muted">
          <PrivacyLink /> · Prefer not to sign in? Try the{' '}
          <a href={PUBLIC_DEMO} className="font-medium text-brand hover:underline">
            browser-only demo
          </a>
          .
        </p>
      </div>
    </div>
  );
}
