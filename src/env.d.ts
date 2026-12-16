/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set to the API's address to keep leads on the server instead of in the browser (see .env.api). */
  readonly VITE_API_URL?: string;
  /** API mode sign-in (Entra External ID): the tenant's ciamlogin.com address, the web app's client ID and the API scope. */
  readonly VITE_ENTRA_AUTHORITY?: string;
  readonly VITE_ENTRA_CLIENT_ID?: string;
  readonly VITE_ENTRA_API_SCOPE?: string;
}
