import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, type Api } from '../src/lib/api';
import { createApiServer } from './app';
import { openDatabase, type Database } from './db/client';

// The browser's own API client, talking over real HTTP to the real server on a spare port.
let database: Database;
let server: ReturnType<typeof createApiServer>;
let url: string;
let api: Api;
const APP = 'http://localhost:5173';

beforeAll(async () => {
  database = await openDatabase();
  server = createApiServer({ db: database.db, allowedOrigins: [APP], now: () => new Date(2027, 2, 1) });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  api = createApi(url);
  await api.leads.reset.mutate();
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
});

describe('the browser client over HTTP', () => {
  it('loads the leads and saves a change', async () => {
    const leads = await api.leads.list.query();
    expect(leads).toHaveLength(120);
    const cold = leads.find((l) => l.status === 'Cold')!;
    const moved = await api.leads.move.mutate({ id: cold.id, status: 'Outbound Sent' });
    expect(moved.status).toBe('Outbound Sent');
    expect((await api.leads.list.query()).find((l) => l.id === cold.id)?.status).toBe('Outbound Sent');
  });

  it("passes the server's reason when a change is refused", async () => {
    const signed = (await api.leads.list.query()).find((l) => l.status === 'Signed')!;
    await expect(api.leads.move.mutate({ id: signed.id, status: 'Lost', lostReason: 'Price' })).rejects.toThrow(
      "A Signed lead can't be marked as lost.",
    );
  });
});

describe('CORS', () => {
  it('lets the app read responses, but not other sites', async () => {
    const preflight = await fetch(`${url}/leads.list`, { method: 'OPTIONS', headers: { Origin: APP } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(APP);

    const other = await fetch(`${url}/leads.list`, { headers: { Origin: 'https://elsewhere.example.com' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
