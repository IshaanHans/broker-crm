/**
 * Starts the API: `npm run dev:server`.
 *
 * Settings (environment variables, all optional locally):
 * - PORT: default 3001.
 * - DATABASE_URL: a Postgres connection string. Without it, data is kept with PGlite in a .data folder
 *   next to this file (server/.data, or dist-server/.data for the production build).
 * - DATABASE_SSL: "false" turns off TLS for DATABASE_URL (a local Postgres without TLS). Default: on, certificate checked.
 * - ALLOWED_ORIGINS: comma-separated sites allowed to call the API from a browser. Default: the Vite dev server.
 * - ANTHROPIC_API_KEY: turns on the AI summary and email draft (Claude Haiku 5.5). Locally it is read from .env, which git ignores.
 * - AI_DAILY_LIMIT: the most AI requests per day, across everyone. Default 50. Each person also has
 *   their own daily allowance by role (USER_DAILY_LIMITS in ai/service.ts).
 * - ENTRA_TENANT_ID, ENTRA_API_CLIENT_ID: the External ID tenant and the API's app registration.
 *   Required: every request then needs a valid sign-in token. Neither is a secret.
 * - AUTH_MANAGERS: comma-separated Entra object IDs of the people who are managers.
 * - AUTH_DISABLED: "true" runs without sign-in, everyone acting as one local manager. For local
 *   development only: refused when NODE_ENV is "production".
 * - BROKERAGE_NAME: the brokerage named in AI email drafts. Default "Example Insurance Brokers".
 * - DEMO_DAILY_RESET: "true" puts the leads back to the sample each day (Sydney time), on the first
 *   signed-in request of the day. Accounts and AI usage are kept. Default: off (local data is kept).
 */
import Anthropic from '@anthropic-ai/sdk';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { generateSampleLeads } from '../shared/sampleLeads';
import { openDatabase } from './db/client';
import { countLeads, replaceLeads } from './leads';
import { createApiServer, type AuthSettings } from './app';
import { dailyDemoReset } from './demoReset';
import { entraVerifier } from './auth';
import type { AiConfig } from './ai/service';
import { AI_MODEL, claudeModel } from './ai/model';

// Local secrets live in .env (never committed). In production they come from the host's settings.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: fine */
}

const port = Number(process.env.PORT ?? 3001);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',').map((o) => o.trim());
const dataDir = fileURLToPath(new URL('./.data', import.meta.url));

/** Sign-in settings. Missing settings stop the server rather than leave the API open. */
function authSettings(): AuthSettings {
  const tenantId = process.env.ENTRA_TENANT_ID?.trim();
  const apiClientId = process.env.ENTRA_API_CLIENT_ID?.trim();
  if (process.env.AUTH_DISABLED?.trim().toLowerCase() === 'true') {
    if (process.env.NODE_ENV === 'production') {
      console.error('AUTH_DISABLED is not allowed in production. Set ENTRA_TENANT_ID and ENTRA_API_CLIENT_ID instead.');
      process.exit(1);
    }
    console.warn('Sign-in is OFF (AUTH_DISABLED=true): every request acts as a local manager. Local development only.');
    return { disabled: true };
  }
  if (!tenantId || !apiClientId) {
    console.error('Sign-in is not configured: set ENTRA_TENANT_ID and ENTRA_API_CLIENT_ID (or AUTH_DISABLED=true for local development).');
    process.exit(1);
  }
  const managers = new Set((process.env.AUTH_MANAGERS ?? '').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean));
  console.log(`Sign-in on (Entra External ID), ${managers.size} manager${managers.size === 1 ? '' : 's'} set.`);
  return { verify: entraVerifier(tenantId, apiClientId), managers };
}

const auth = authSettings();

/** Stops with a clear message if the port is taken, e.g. by an API server already running. */
function portTaken(e: NodeJS.ErrnoException): never {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${port} is already in use. Is another API server running? Stop it, or set PORT to a different number.`);
  process.exit(1);
}

// Check the port before opening the database, so a second copy started by mistake stops here
// instead of opening the same local database as the one already running.
await new Promise<void>((resolve) => {
  const probe = createServer()
    .once('error', portTaken)
    .once('listening', () => probe.close(() => resolve()))
    .listen(port);
});

const { db, close } = await openDatabase({
  url: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL?.trim().toLowerCase() !== 'false',
  dataDir,
});

// A new, empty database starts with the generated sample, like the browser demo.
if ((await countLeads(db)) === 0) {
  await replaceLeads(db, generateSampleLeads({ asOf: new Date() }));
  console.log('Empty database: loaded the sample leads.');
}

const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
const hasKey = !!apiKey && apiKey !== 'paste-your-key-here';
const ai: AiConfig = {
  model: hasKey ? claudeModel(new Anthropic({ apiKey, timeout: 30_000 })) : null,
  dailyLimit: Number(process.env.AI_DAILY_LIMIT ?? 50),
  brokerageName: process.env.BROKERAGE_NAME?.trim() || undefined,
};
console.log(hasKey ? `AI features on (${AI_MODEL}, up to ${ai.dailyLimit} requests a day).` : 'AI features off: no ANTHROPIC_API_KEY in .env.');

const demoReset = process.env.DEMO_DAILY_RESET?.trim().toLowerCase() === 'true' ? dailyDemoReset() : undefined;
if (demoReset) console.log('Nightly demo reset on: the first signed-in request each day (Sydney time) restores the sample leads.');

const server = createApiServer({ db, allowedOrigins, ai, auth, demoReset });

server.once('error', portTaken);
server.listen(port, () => {
  console.log(`API listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'Postgres' : `PGlite in ${dataDir}`})`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void close().then(() => process.exit(0));
  });
}
