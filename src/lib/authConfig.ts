/**
 * The sign-in settings from the build (API mode only). Kept apart from auth.ts so the
 * browser-only demo can check for them without downloading the sign-in library.
 */
export interface AuthConfig {
  /** e.g. https://<tenant>.ciamlogin.com/ */
  authority: string;
  /** The web app's client ID. */
  clientId: string;
  /** The API scope, e.g. api://<api client id>/access_as_user */
  apiScope: string;
}

/** The sign-in settings from the build, or null when this build doesn't sign in. */
export function authConfigFromEnv(): AuthConfig | null {
  const authority = import.meta.env.VITE_ENTRA_AUTHORITY?.trim();
  const clientId = import.meta.env.VITE_ENTRA_CLIENT_ID?.trim();
  const apiScope = import.meta.env.VITE_ENTRA_API_SCOPE?.trim();
  return authority && clientId && apiScope ? { authority, clientId, apiScope } : null;
}
