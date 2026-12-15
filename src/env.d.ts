/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set to the API's address to keep leads on the server instead of in the browser (see .env.api). */
  readonly VITE_API_URL?: string;
}
