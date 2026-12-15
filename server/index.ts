/**
 * Starts the API: `npm run dev:server`.
 *
 * Settings (environment variables, all optional locally):
 * - PORT: default 3001.
 * - DATABASE_URL: a Postgres connection string. Without it, data is kept with PGlite in server/.data.
 * - ALLOWED_ORIGINS: comma-separated sites allowed to call the API from a browser. Default: the Vite dev server.
 */
import { fileURLToPath } from 'node:url';
import { generateSampleLeads } from '../shared/sampleLeads';
import { openDatabase } from './db/client';
import { countLeads, replaceLeads } from './leads';
import { createApiServer } from './app';

const port = Number(process.env.PORT ?? 3001);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',').map((o) => o.trim());
const dataDir = fileURLToPath(new URL('./.data', import.meta.url));

const { db, close } = await openDatabase({ url: process.env.DATABASE_URL, dataDir });

// A new, empty database starts with the generated sample, like the browser demo.
if ((await countLeads(db)) === 0) {
  await replaceLeads(db, generateSampleLeads({ asOf: new Date() }));
  console.log('Empty database: loaded the sample leads.');
}

const server = createApiServer({ db, allowedOrigins });

server.listen(port);
console.log(`API listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'Postgres' : 'PGlite in server/.data'})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void close().then(() => process.exit(0));
  });
}
