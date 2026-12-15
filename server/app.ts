/**
 * The HTTP server around the API router: CORS for the allowed sites and a body-size limit.
 * index.ts starts it for real; the tests start it on a spare port.
 */
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import type { AiConfig } from './ai/service';
import type { Db } from './db/client';
import { appRouter } from './router';

export function createApiServer({ db, allowedOrigins, now = () => new Date(), ai }: { db: Db; allowedOrigins: string[]; now?: () => Date; ai?: AiConfig }) {
  return createHTTPServer({
    router: appRouter,
    createContext: () => ({ db, now, ai }),
    // Allows CSV imports of a few thousand leads; larger bodies are refused.
    maxBodySize: 6 * 1024 * 1024,
    // Browsers only let the listed sites read responses (CORS).
    middleware: (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'content-type, trpc-accept, x-trpc-source');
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
