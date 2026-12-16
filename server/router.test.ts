import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateSampleLeads } from '../shared/sampleLeads';
import { openDatabase, type Database } from './db/client';
import { appRouter } from './router';
import { makeUser } from './testing';
import type { User } from './users';

// Each run uses a fresh in-memory Postgres (PGlite) with the real migrations applied.
const today = new Date(2027, 2, 1); // 1 Mar 2027
let database: Database;
let manager: User;
const api = () => appRouter.createCaller({ db: database.db, now: () => today, user: manager });

beforeAll(async () => {
  database = await openDatabase();
  manager = await makeUser(database.db, 'manager');
});
afterAll(() => database.close());
beforeEach(async () => {
  await api().leads.reset();
});

const sample = generateSampleLeads({ asOf: today });
const first = (status: string) => sample.find((l) => l.status === status)!;

describe('leads.list', () => {
  it('returns the sample exactly as the browser generates it', async () => {
    const leads = await api().leads.list();
    // The database adds an (empty) activity list; otherwise every field round-trips unchanged.
    expect(leads.map(({ activity: _activity, ...l }) => l)).toEqual(sample);
  });
});

describe('leads.move', () => {
  it('moves a lead, dates the change and records it', async () => {
    const cold = first('Cold');
    const moved = await api().leads.move({ id: cold.id, status: 'Outbound Sent' });
    expect(moved).toMatchObject({ status: 'Outbound Sent', statusChangedDate: '2027-03-01', signedDate: null });
    expect(moved.activity?.[0]).toMatchObject({ kind: 'status', text: 'Moved from Cold to Outbound Sent' });
  });

  it('signs a quote with its policy details', async () => {
    const quote = first('Quote Sent');
    const signed = await api().leads.move({ id: quote.id, status: 'Signed', insuranceType: 'General Property', premium: 5200 });
    expect(signed).toMatchObject({ status: 'Signed', signedDate: '2027-03-01', insuranceType: 'General Property', premium: 5200 });
  });

  it('refuses a quote with no premium, and a signed lead marked lost', async () => {
    await expect(api().leads.move({ id: first('Cold').id, status: 'Quote Sent' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Moving to Quote Sent needs an insurance type.',
    });
    await expect(api().leads.move({ id: first('Signed').id, status: 'Lost', lostReason: 'Price' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: "A Signed lead can't be marked as lost.",
    });
  });

  it('marks a lead lost with a reason, then reopens it', async () => {
    const quote = first('Quote Sent');
    const lost = await api().leads.move({ id: quote.id, status: 'Lost', lostReason: 'Price' });
    expect(lost).toMatchObject({ status: 'Lost', lostFrom: 'Quote Sent', lostReason: 'Price', premium: quote.premium });

    const reopened = await api().leads.move({ id: quote.id, status: 'Quote Sent' });
    expect(reopened.status).toBe('Quote Sent');
    expect(reopened).not.toHaveProperty('lostFrom');
    expect(reopened.activity?.map((a) => a.text)).toEqual(['Reopened at Quote Sent', 'Marked as lost at Quote Sent: Price']);
  });

  it('rejects bad input before it reaches the database', async () => {
    await expect(api().leads.move({ id: first('Cold').id, status: 'Won' as never })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(api().leads.move({ id: "LD-1'; drop table leads;--", status: 'Cold' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(api().leads.move({ id: 'LD-9999', status: 'Cold' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('leads.reassign and leads.addNote', () => {
  it('records both in the activity, newest first', async () => {
    const lead = first('Cold');
    await api().leads.reassign({ id: lead.id, broker: 'Chloe Tan' === lead.broker ? 'Sam Patel' : 'Chloe Tan' });
    const noted = await api().leads.addNote({ id: lead.id, text: '  Called, will ring back Friday.  ' });
    expect(noted.activity?.map((a) => a.kind)).toEqual(['note', 'broker']);
    expect(noted.activity?.[0].text).toBe('Called, will ring back Friday.');
  });
});

describe('leads.create', () => {
  it('gives the next ID and starts the lead as Cold', async () => {
    const lead = await api().leads.create({
      clientName: 'Harbour Lights Pty Ltd',
      entityType: 'Pty Ltd',
      contactName: 'Jo Rivera',
      contactEmail: 'jo@harbour-lights.example.com',
      contactPhone: '(02) 5550 1234',
      address: '1 Wharf Rd',
      city: 'Sydney',
      state: 'NSW',
      industry: 'Hospitality',
      annualRevenue: 900_000,
      employees: 8,
      broker: 'Ava Lindqvist',
    });
    expect(lead).toMatchObject({ id: 'LD-0121', status: 'Cold', createdDate: '2027-03-01', premium: null });
    expect(lead.activity?.[0].text).toBe('Lead created');
    expect(await api().leads.list()).toHaveLength(121);
  });

  it('refuses an invalid email', async () => {
    await expect(
      api().leads.create({ ...sample[0], contactEmail: 'not-an-email', entityType: 'Pty Ltd', state: 'NSW' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('leads.importCsv', () => {
  it('replaces every lead with the example file', async () => {
    const csv = readFileSync(new URL('../data/leads.csv', import.meta.url), 'utf8');
    expect(await api().leads.importCsv({ csv })).toEqual({ imported: 120, errors: [] });
    const leads = await api().leads.list();
    expect(leads).toHaveLength(120);
    expect(new Set(leads.map((l) => l.broker)).size).toBe(6);
  });

  it('keeps the current leads when no row can be used', async () => {
    const result = await api().leads.importCsv({ csv: 'Client Name\nNobody\n' });
    expect(result.imported).toBe(0);
    expect(result.errors[0]).toMatch(/^Missing columns/);
    expect(await api().leads.list()).toHaveLength(120);
  });
});

describe('the database rules', () => {
  it('rejects a row that breaks them, even if the app were bypassed', async () => {
    // Drizzle wraps the Postgres error; the constraint that stopped it is in the cause.
    const error = await database.db.execute(sql`update leads set signed_date = null where status = 'Signed'`).catch((e: Error) => e);
    expect((error as Error).cause).toMatchObject({ message: expect.stringMatching(/leads_signed_date/) });
  });
});
