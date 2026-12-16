import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, type Api } from '../src/lib/api';
import { createApiServer } from './app';
import { openDatabase, type Database } from './db/client';
import { testKeys } from './testing';

// The browser's own API client, talking over real HTTP to the real server on a spare port.
let database: Database;
let server: ReturnType<typeof createApiServer>;
let url: string;
let api: Api;
let token: Awaited<ReturnType<typeof testKeys>>['token'];
const APP = 'http://localhost:5173';
const MANAGER_OID = '0b5c4d1e-8f2a-4c6b-9d3e-7a1f2b3c4d5e';

beforeAll(async () => {
  database = await openDatabase();
  const keys = await testKeys();
  token = keys.token;
  server = createApiServer({
    db: database.db,
    allowedOrigins: [APP],
    now: () => new Date(2027, 2, 1),
    auth: { verify: keys.verify, managers: new Set([MANAGER_OID]) },
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const managerToken = await token({ oid: MANAGER_OID, name: 'Morgan Manager' });
  api = createApi(url, async () => managerToken);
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

describe('sign-in over HTTP', () => {
  it('answers /health without a token, and nothing else', async () => {
    expect((await fetch(`${url}/health`)).status).toBe(200);
    expect((await fetch(`${url}/leads.list`)).status).toBe(401);
    expect((await fetch(`${url}/leads.list`, { headers: { Authorization: 'Bearer not-a-token' } })).status).toBe(401);
    await expect(createApi(url).leads.list.query()).rejects.toThrow('Please sign in.');
  });

  it('refuses an expired token', async () => {
    const expired = await token({}, { expiresIn: Math.floor(Date.now() / 1000) - 3600 });
    await expect(createApi(url, async () => expired).leads.list.query()).rejects.toThrow('Please sign in.');
  });

  it('signs a new person up as a visitor, and the manager in settings as a manager', async () => {
    const visitorToken = await token({ name: 'Riley Recruiter' });
    const visitor = createApi(url, async () => visitorToken);
    expect(await visitor.me.query()).toMatchObject({ displayName: 'Riley Recruiter', role: 'visitor', broker: null, aiDailyLimit: 5 });
    await expect(visitor.leads.reset.mutate()).rejects.toThrow('Only a manager can do that.');
    expect(await api.me.query()).toMatchObject({ displayName: 'Morgan Manager', role: 'manager' });
  });
});

describe('CORS', () => {
  it('lets the app read responses, but not other sites', async () => {
    const preflight = await fetch(`${url}/leads.list`, { method: 'OPTIONS', headers: { Origin: APP } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(APP);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');

    const other = await fetch(`${url}/leads.list`, { headers: { Origin: 'https://elsewhere.example.com' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
