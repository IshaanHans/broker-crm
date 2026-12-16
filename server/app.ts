/**
 * The HTTP server around the API router: sign-in, CORS for the allowed sites and a body-size limit.
 * index.ts starts it for real; the tests start it on a spare port.
 */
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import type { AiConfig } from './ai/service';
import { AuthError, bearerToken, type Identity, type VerifyToken } from './auth';
import type { Db } from './db/client';
import type { DemoReset } from './demoReset';
import { appRouter, type Context } from './router';
import { userFor } from './users';

export type AuthSettings =
  /** Real sign-in: every request needs a valid token. `managers` lists the Entra object IDs of managers. */
  | { verify: VerifyToken; managers: ReadonlySet<string> }
  /** Local development without sign-in: everyone is one local manager. Refused in production (index.ts). */
  | { disabled: true };

/** The single user when sign-in is turned off locally. */
export const LOCAL_DEVELOPER: Identity = { oid: '00000000-0000-0000-0000-000000000000', name: 'Local developer' };

export function createApiServer({
  db,
  allowedOrigins,
  now = () => new Date(),
  ai,
  auth,
  demoReset,
}: {
  db: Db;
  allowedOrigins: string[];
  now?: () => Date;
  ai?: AiConfig;
  auth: AuthSettings;
  /** The nightly demo reset (DEMO_DAILY_RESET); off when missing. */
  demoReset?: DemoReset;
}) {
  /** The user for a request: from a valid token, or none (the router then answers 401). */
  async function signedInUser(authorization: string | undefined): Promise<Context['user']> {
    if ('disabled' in auth) return userFor(db, LOCAL_DEVELOPER, new Set([LOCAL_DEVELOPER.oid]));
    const token = bearerToken(authorization);
    if (!token) return null;
    try {
      return await userFor(db, await auth.verify(token), auth.managers);
    } catch (e) {
      if (e instanceof AuthError) return null; // expired, wrong audience, bad signature…: treated as signed out
      throw e;
    }
  }

  return createHTTPServer({
    router: appRouter,
    createContext: async ({ req }): Promise<Context> => ({ db, now, ai, demoReset, user: await signedInUser(req.headers.authorization) }),
    // Allows CSV imports of a few thousand leads; larger bodies are refused.
    maxBodySize: 6 * 1024 * 1024,
    // Browsers only let the listed sites read responses (CORS).
    middleware: (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, trpc-accept, x-trpc-source');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return;
      }
      next();
    },
    onError: ({ error, path }) => {
      if (error.code === 'INTERNAL_SERVER_ERROR') console.error(`Error in ${path ?? 'request'}:`, error);
    },
  });
}
