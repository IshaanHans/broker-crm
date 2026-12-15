/**
 * Starts the API: `npm run dev:server`.
 *
 * Settings (environment variables, all optional locally):
 * - PORT: default 3001.
 * - DATABASE_URL: a Postgres connection string. Without it, data is kept with PGlite in server/.data.
 * - ALLOWED_ORIGINS: comma-separated sites allowed to call the API from a browser. Default: the Vite dev server.
 * - ANTHROPIC_API_KEY: turns on the AI summary and email draft (Claude Haiku 5.5). Locally it is read from .env, which git ignores.
 * - AI_DAILY_LIMIT: the most AI requests per day, across everyone. Default 50.
 * - BROKERAGE_NAME: the brokerage named in AI email drafts. Default "Example Insurance Brokers".
 */
import Anthropic from '@anthropic-ai/sdk';
import { fileURLToPath } from 'node:url';
import { generateSampleLeads } from '../shared/sampleLeads';
import { openDatabase } from './db/client';
import { countLeads, replaceLeads } from './leads';
import { createApiServer } from './app';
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

const { db, close } = await openDatabase({ url: process.env.DATABASE_URL, dataDir });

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

const server = createApiServer({ db, allowedOrigins, ai });

server.listen(port);
console.log(`API listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'Postgres' : 'PGlite in server/.data'})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void close().then(() => process.exit(0));
  });
}
