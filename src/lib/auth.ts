/**
 * Sign-in for API mode, with Microsoft Entra External ID (MSAL, redirect flow with PKCE).
 *
 * Only API builds sign in: the browser-only demo has no server and no accounts. The settings
 * below aren't secrets (any sign-in page shows them); they come from .env.api.local locally and
 * from GitHub variables in the Azure deploy. Tokens stay in this tab's sessionStorage.
 */
import {
  BrowserAuthError,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser';
import type { AuthConfig } from './authConfig';

export interface Auth {
  account: AccountInfo | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** An access token for the API, renewed silently; signs in again if it can't be. */
  getToken: () => Promise<string | null>;
}

/**
 * Starts MSAL and finishes a sign-in if the page is returning from one. Must run before the
 * app reads the URL: the sign-in result arrives in the query string and is removed here.
 */
export async function startAuth(config: AuthConfig): Promise<Auth> {
  const msal = new PublicClientApplication({
    auth: {
      clientId: config.clientId,
      authority: config.authority,
      knownAuthorities: [new URL(config.authority).host],
      redirectUri: `${window.location.origin}/`,
      postLogoutRedirectUri: `${window.location.origin}/`,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await msal.initialize();
  const result = await msal.handleRedirectPromise();
  const account = result?.account ?? msal.getAllAccounts()[0] ?? null;
  if (account) msal.setActiveAccount(account);

  const scopes = [config.apiScope];
  // Comes back to the same page (hash route included) after signing in.
  const signIn = () => msal.loginRedirect({ scopes, redirectStartPage: window.location.href });

  return {
    account,
    signIn,
    signOut: () => msal.logoutRedirect({ account: msal.getActiveAccount() ?? undefined }),
    getToken: async () => {
      const active = msal.getActiveAccount();
      if (!active) return null;
      try {
        return (await msal.acquireTokenSilent({ scopes, account: active })).accessToken;
      } catch (e) {
        if (e instanceof InteractionRequiredAuthError || (e instanceof BrowserAuthError && e.errorCode === 'monitor_window_timeout')) {
          await msal.acquireTokenRedirect({ scopes, account: active, redirectStartPage: window.location.href });
          return null; // the page is leaving for the sign-in page
        }
        throw e;
      }
    },
  };
}
