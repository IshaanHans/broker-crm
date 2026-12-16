import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { openDatabase, type Database } from './db/client';
import { aiUsage, aiUserUsage, demoResets } from './db/schema';
import { dailyDemoReset, resetIfNewDay, sydneyDay, type DemoReset } from './demoReset';
import { appRouter } from './router';
import { makeUser } from './testing';
import { listUsers, type User } from './users';

let database: Database;
let manager: User;
let visitor: User;
let clock: Date;
let demoReset: DemoReset | undefined;
const as = (user: User | null) => appRouter.createCaller({ db: database.db, now: () => clock, user, demoReset });

// 14 Dec 2026, 9 pm in Sydney (10 am UTC).
const evening = new Date('2026-12-14T10:00:00Z');
// Ten minutes past midnight on 15 Dec in Sydney (still 14 Dec in UTC).
const afterMidnight = new Date('2026-12-14T13:10:00Z');

beforeAll(async () => {
  database = await openDatabase();
  manager = await makeUser(database.db, 'manager');
  visitor = await makeUser(database.db, 'visitor');
});
afterAll(() => database.close());
beforeEach(async () => {
  clock = evening;
  demoReset = undefined;
  await as(manager).leads.reset();
  await database.db.delete(demoResets);
});

/** Makes a visible change: a note on the first lead. */
async function changeSomething() {
  const [first] = await as(manager).leads.list();
  await as(manager).leads.addNote({ id: first.id, text: 'Changed by a visitor' });
  return first.id;
}
const notesOn = async (id: string) => (await as(manager).leads.list()).find((l) => l.id === id)!.activity!.filter((a) => a.kind === 'note').length;

describe('sydneyDay', () => {
  it('uses the date in Sydney, not UTC', () => {
    expect(sydneyDay(evening)).toBe('2026-12-14');
    expect(sydneyDay(afterMidnight)).toBe('2026-12-15');
    expect(sydneyDay(new Date('2026-06-30T14:30:00Z'))).toBe('2026-07-01'); // winter, UTC+10
  });
});

describe('resetIfNewDay', () => {
  it('resets once a day, with leads dated from today', async () => {
    const id = await changeSomething();
    expect(await resetIfNewDay(database.db, evening)).toBe(true);
    expect(await notesOn(id)).toBe(0);

    await changeSomething();
    expect(await resetIfNewDay(database.db, evening)).toBe(false); // same day: kept
    expect(await notesOn(id)).toBe(1);

    expect(await resetIfNewDay(database.db, afterMidnight)).toBe(true); // next day in Sydney
    expect(await notesOn(id)).toBe(0);
    expect(await as(manager).leads.list()).toHaveLength(120);
  });

  it('resets only once when two requests arrive together', async () => {
    const results = await Promise.all([resetIfNewDay(database.db, evening), resetIfNewDay(database.db, evening)]);
    expect(results.sort()).toEqual([false, true]);
  });

  it('keeps accounts and AI usage', async () => {
    const day = sydneyDay(evening);
    await database.db.insert(aiUsage).values({ day, requests: 7 }).onConflictDoUpdate({ target: aiUsage.day, set: { requests: 7 } });
    await database.db.insert(aiUserUsage).values({ userId: visitor.id, day, requests: 3 }).onConflictDoUpdate({ target: [aiUserUsage.userId, aiUserUsage.day], set: { requests: 3 } });
    const usersBefore = await listUsers(database.db);

    expect(await resetIfNewDay(database.db, evening)).toBe(true);
    expect(await listUsers(database.db)).toEqual(usersBefore);
    expect(await database.db.select().from(aiUsage)).toContainEqual({ day, requests: 7 });
    expect(await database.db.select().from(aiUserUsage)).toContainEqual({ userId: visitor.id, day, requests: 3 });
  });

  it("leaves everything as it was if the reset fails, so the next request tries again", async () => {
    const id = await changeSomething();
    // Breaks the leads table for a moment so the insert fails inside the reset's transaction.
    await database.db.execute(sql`alter table leads add constraint test_block check (false) not valid`);
    try {
      await expect(resetIfNewDay(database.db, evening)).rejects.toThrow();
    } finally {
      await database.db.execute(sql`alter table leads drop constraint test_block`);
    }
    expect(await database.db.select().from(demoResets)).toEqual([]);
    expect(await notesOn(id)).toBe(1);
    expect(await resetIfNewDay(database.db, evening)).toBe(true);
  });
});

describe('the reset in the API', () => {
  it('runs on the first signed-in request of the day, then not again that day', async () => {
    demoReset = dailyDemoReset();
    const id = await changeSomething(); // the first request of the day: resets, then adds the note
    expect(await notesOn(id)).toBe(1);
    await changeSomething();
    expect(await notesOn(id)).toBe(2);

    clock = afterMidnight;
    expect(await notesOn(id)).toBe(0);
  });

  it('checks the database only once a day per server', async () => {
    demoReset = dailyDemoReset();
    const transaction = vi.spyOn(database.db, 'transaction');
    await Promise.all([as(visitor).leads.list(), as(visitor).leads.list(), as(visitor).me()]);
    await as(visitor).leads.list();
    expect(transaction).toHaveBeenCalledTimes(1);
    transaction.mockRestore();
  });

  it('is off unless turned on, and never runs for health checks or signed-out requests', async () => {
    const id = await changeSomething();
    expect(await as(visitor).me()).toMatchObject({ dailyReset: false });

    demoReset = dailyDemoReset();
    await as(null).health();
    await expect(as(null).leads.list()).rejects.toThrow('Please sign in.');
    expect(await database.db.select().from(demoResets)).toEqual([]);
    expect(await notesOn(id)).toBe(0); // ...the first signed-in request (this one) resets
    expect(await as(visitor).me()).toMatchObject({ dailyReset: true });
  });
});
