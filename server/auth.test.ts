import { SignJWT, generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Lead } from '../shared/types';
import type { AiConfig } from './ai/service';
import { bearerToken, entraExternalId } from './auth';
import { openDatabase, type Database } from './db/client';
import { aiUsage, aiUserUsage } from './db/schema';
import type { AiModel } from './ai/model';
import { appRouter } from './router';
import { TEST_RULES, makeUser, testKeys } from './testing';
import { userFor, type User } from './users';

describe('token checks', () => {
  let keys: Awaited<ReturnType<typeof testKeys>>;
  beforeAll(async () => {
    keys = await testKeys();
  });

  it('accepts a valid token and reads the user from it', async () => {
    const oid = 'A1B2C3D4-0000-4000-8000-000000000001';
    expect(await keys.verify(await keys.token({ oid, name: '  Alex Broker ' }))).toEqual({ oid: oid.toLowerCase(), name: 'Alex Broker' });
    expect(await keys.verify(await keys.token({ name: undefined }))).toMatchObject({ name: null });
  });

  it.each([
    ['an expired token', () => keys.token({}, { expiresIn: Math.floor(Date.now() / 1000) - 120 })],
    ['another app as the audience', () => keys.token({ aud: '00000000-0000-0000-0000-000000000000' })],
    ['another tenant as the issuer', () => keys.token({ iss: 'https://login.microsoftonline.com/common/v2.0' })],
    ['no access_as_user scope', () => keys.token({ scp: 'User.Read' })],
    ['no user ID', () => keys.token({ oid: undefined })],
    ['a user ID that is not a GUID', () => keys.token({ oid: "1' or '1'='1" })],
  ])('refuses %s', async (_what, make) => {
    await expect(keys.verify(await make())).rejects.toThrow('Token refused');
  });

  it('refuses a token signed with a different key', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    await expect(keys.verify(await keys.token({}, { key: privateKey }))).rejects.toThrow('Token refused');
  });

  it('refuses an unsigned token and a token signed with a shared secret', async () => {
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ oid: crypto.randomUUID(), scp: 'access_as_user', aud: TEST_RULES.audience, iss: TEST_RULES.issuer, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url')}.`;
    await expect(keys.verify(unsigned)).rejects.toThrow('Token refused');
    const hs = await new SignJWT({ oid: crypto.randomUUID(), scp: 'access_as_user' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(TEST_RULES.issuer)
      .setAudience(TEST_RULES.audience)
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('a-guessable-shared-secret-of-32-bytes!'));
    await expect(keys.verify(hs)).rejects.toThrow('Token refused');
  });

  it('reads only well-formed Bearer headers', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('bearer abc')).toBeNull();
    expect(bearerToken('Bearer abc def')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });

  it('uses the External ID issuer and key address for the tenant', () => {
    const { rules, jwksUrl } = entraExternalId('t-id', 'api-id');
    expect(rules).toEqual({ issuer: 'https://t-id.ciamlogin.com/t-id/v2.0', audience: 'api-id', scope: 'access_as_user' });
    expect(jwksUrl.href).toBe('https://t-id.ciamlogin.com/t-id/discovery/v2.0/keys');
  });
});

// Roles, checked on the server for every procedure.
const today = new Date(2027, 2, 1);
let database: Database;
let leads: Lead[];
let manager: User, broker: User, visitor: User;
let mine: Lead, theirs: Lead;

/** A fake model that always gives an answer that passes the checks. */
const fake: AiModel = {
  id: 'fake-model',
  summary: async (facts) => ({ kind: 'ok', output: { summary: `A ${facts.industry} business.`, nextStep: 'Call the client.', flags: [] } }),
  email: async () => ({ kind: 'ok', output: { subject: 'Following up', body: 'Hi {{firstName}},\n\nJust checking in.\n\nThanks,\n{{brokerName}}' } }),
  question: async () => ({
    kind: 'ok',
    output: {
      answerable: true, reason: '', title: 'Leads', metric: 'leads', groupBy: 'none', sort: 'highest', listOrder: 'premium', limit: null,
      filters: {
        stages: [], brokers: [], insuranceTypes: [], industries: [], states: [], lostReasons: [],
        overdueOnly: false, createdFrom: null, createdTo: null, signedFrom: null, signedTo: null,
      },
    },
  }),
};
const AI: AiConfig = { model: fake, dailyLimit: 50 };
const as = (user: User | null, ai: AiConfig = AI) => appRouter.createCaller({ db: database.db, now: () => today, ai, user });

beforeAll(async () => {
  database = await openDatabase();
  manager = await makeUser(database.db, 'manager');
});
afterAll(() => database.close());
beforeEach(async () => {
  await as(manager).leads.reset();
  await database.db.delete(aiUsage);
  await database.db.delete(aiUserUsage);
  leads = await as(manager).leads.list();
  mine = leads[0];
  theirs = leads.find((l) => l.broker !== mine.broker)!;
  broker = await makeUser(database.db, 'broker', mine.broker);
  visitor = await makeUser(database.db, 'visitor');
});

describe('signing in', () => {
  it('refuses every procedure except health without a user', async () => {
    const anon = as(null);
    expect(await anon.health()).toEqual({ ok: true });
    await expect(anon.leads.list()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(anon.me()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(anon.ai.ask({ question: 'How many leads?', broker: null })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('creates a visitor on first sign-in, keeps the name current, and promotes listed managers', async () => {
    const oid = crypto.randomUUID();
    const first = await userFor(database.db, { oid, name: 'Sam Visitor' }, new Set());
    expect(first).toMatchObject({ role: 'visitor', displayName: 'Sam Visitor', broker: null });
    const again = await userFor(database.db, { oid, name: 'Sam V.' }, new Set());
    expect(again).toMatchObject({ id: first.id, displayName: 'Sam V.' });
    expect(await userFor(database.db, { oid, name: null }, new Set())).toMatchObject({ displayName: 'Sam V.' });
    expect(await userFor(database.db, { oid, name: null }, new Set([oid]))).toMatchObject({ id: first.id, role: 'manager' });
  });
});

describe('a broker', () => {
  it('lists only their own leads', async () => {
    const list = await as(broker).leads.list();
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((l) => l.broker === mine.broker)).toBe(true);
    expect(list).toHaveLength(leads.filter((l) => l.broker === mine.broker).length);
  });

  it("can't reach another broker's lead by ID: it is not found", async () => {
    const b = as(broker);
    for (const attempt of [
      () => b.leads.move({ id: theirs.id, status: 'Lost', lostReason: 'Price' }),
      () => b.leads.addNote({ id: theirs.id, text: 'Sneaky note' }),
      () => b.ai.summary({ id: theirs.id }),
      () => b.ai.generateSummary({ id: theirs.id }),
      () => b.ai.draftEmail({ id: theirs.id }),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'NOT_FOUND', message: `Lead ${theirs.id} not found.` });
    }
    const untouched = (await as(manager).leads.list()).find((l) => l.id === theirs.id)!;
    expect(untouched).toEqual(theirs);
  });

  it('works on their own leads', async () => {
    const b = as(broker);
    expect((await b.leads.addNote({ id: mine.id, text: 'Called the client.' })).activity?.[0].text).toBe('Called the client.');
    expect(await b.ai.generateSummary({ id: mine.id })).toMatchObject({ status: 'ready' });
    expect(await b.ai.draftEmail({ id: mine.id })).toMatchObject({ status: 'ready' });
  });

  it('creates leads only as themselves', async () => {
    const created = await as(broker).leads.create({
      clientName: 'Example Bakery Pty Ltd', entityType: 'Pty Ltd', contactName: 'Jo Citizen', contactEmail: 'jo@example.com',
      contactPhone: '', address: '', city: 'Bendigo', state: 'VIC', industry: 'Retail', annualRevenue: 400_000, employees: 4,
      broker: theirs.broker,
    });
    expect(created.broker).toBe(mine.broker);
  });

  it("can't reassign, import, reset or manage users", async () => {
    const b = as(broker);
    await expect(b.leads.reassign({ id: mine.id, broker: theirs.broker })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(b.leads.importCsv({ csv: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(b.leads.reset()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(b.users.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(b.users.setRole({ id: broker.id, role: 'manager' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it("gets pipeline answers about their own leads only, even when asking about someone else's", async () => {
    const answer = await as(broker).ai.ask({ question: 'How many leads?', broker: theirs.broker });
    if (answer.status !== 'ready' || answer.answer.kind !== 'value') throw new Error(`expected a value, got ${JSON.stringify(answer)}`);
    expect(answer.answer.value).toBe(leads.filter((l) => l.broker === mine.broker).length);
    expect(answer.readAs).toContain(`${mine.broker}'s leads only`);
  });
});

describe('a visitor', () => {
  it('sees every (fictional) lead and can work on them', async () => {
    const v = as(visitor);
    expect(await v.leads.list()).toHaveLength(leads.length);
    const open = leads.find((l) => l.status === 'Cold')!;
    expect((await v.leads.move({ id: open.id, status: 'Lost', lostReason: 'Price' })).status).toBe('Lost');
  });

  it("can't reassign, import, reset or manage users", async () => {
    const v = as(visitor);
    await expect(v.leads.reassign({ id: mine.id, broker: theirs.broker })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(v.leads.importCsv({ csv: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(v.leads.reset()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(v.users.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('a manager', () => {
  it('sees everyone and sets roles, but not their own', async () => {
    const m = as(manager);
    const listed = await m.users.list();
    expect(listed.map((u) => u.id)).toEqual(expect.arrayContaining([manager.id, broker.id, visitor.id]));
    expect(listed[0]).not.toHaveProperty('oid');
    expect(await m.users.setRole({ id: visitor.id, role: 'broker', broker: theirs.broker })).toMatchObject({ role: 'broker', broker: theirs.broker });
    expect(await m.users.setRole({ id: visitor.id, role: 'visitor' })).toMatchObject({ role: 'visitor', broker: null });
    await expect(m.users.setRole({ id: manager.id, role: 'visitor' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(m.users.setRole({ id: visitor.id, role: 'broker' } as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('can reassign any lead', async () => {
    expect((await as(manager).leads.reassign({ id: theirs.id, broker: mine.broker })).broker).toBe(mine.broker);
    expect((await as(broker).leads.list()).some((l) => l.id === theirs.id)).toBe(true);
  });
});

describe('AI limits', () => {
  it("stops a visitor at their own daily allowance, without touching anyone else's", async () => {
    const v = as(visitor, { ...AI, userLimits: { manager: 50, broker: 20, visitor: 2 } });
    expect((await v.ai.draftEmail({ id: mine.id })).status).toBe('ready');
    expect((await v.ai.draftEmail({ id: mine.id })).status).toBe('ready');
    expect(await v.ai.draftEmail({ id: mine.id })).toMatchObject({
      status: 'unavailable',
      reason: 'daily_limit',
      message: "You've used your 2 AI requests for today. They reset tomorrow.",
    });
    expect((await as(manager).ai.draftEmail({ id: mine.id })).status).toBe('ready');
  });

  it("stops everyone at the overall limit, and doesn't count a refused request against the person", async () => {
    const tight: AiConfig = { ...AI, dailyLimit: 1 };
    expect((await as(manager, tight).ai.draftEmail({ id: mine.id })).status).toBe('ready');
    expect(await as(visitor, tight).ai.draftEmail({ id: mine.id })).toMatchObject({
      reason: 'daily_limit',
      message: "Today's limit of 1 AI requests for the whole app has been reached. It resets tomorrow.",
    });
    const counts = await database.db.select().from(aiUserUsage);
    expect(counts).toEqual([expect.objectContaining({ userId: manager.id, requests: 1 })]);
  });
});
