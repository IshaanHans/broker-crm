import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Lead } from '../shared/types';
import { openDatabase, type Database } from './db/client';
import { aiUsage } from './db/schema';
import type { LeadFacts } from './ai/facts';
import { leadFacts, scrub } from './ai/facts';
import type { AiConfig } from './ai/service';
import { checkSummary, type AiSummary, type ModelResult, type SummaryModel } from './ai/summary';
import { appRouter } from './router';

// No real API calls: a fake model records what it was sent and returns a canned answer.
const today = new Date(2027, 2, 1); // 1 Mar 2027
let database: Database;
let sent: LeadFacts[];
let reply: (facts: LeadFacts) => ModelResult | Promise<ModelResult>;

const fake: SummaryModel = {
  id: 'fake-model',
  async generate(facts) {
    sent.push(facts);
    return reply(facts);
  },
};
const goodAnswer = (facts: LeadFacts): ModelResult => ({
  kind: 'ok',
  output: {
    summary: `A ${facts.revenueBand.toLowerCase()} ${facts.industry} business in ${facts.state}. It has been at ${facts.stage} for ${facts.daysInStage} days.`,
    nextStep: 'Call the client to follow up.',
    flags: [{ tone: 'info', text: 'Worth a follow-up call' }],
  },
});

const api = (ai: AiConfig = { model: fake, dailyLimit: 5 }) => appRouter.createCaller({ db: database.db, now: () => today, ai });

beforeAll(async () => {
  database = await openDatabase();
});
afterAll(() => database.close());
beforeEach(async () => {
  sent = [];
  reply = goodAnswer;
  await api().leads.reset();
  await database.db.delete(aiUsage); // each test starts with a fresh daily allowance
});

const firstLead = async (status: Lead['status']) => (await api().leads.list()).find((l) => l.status === status)!;

describe('ai.generateSummary', () => {
  it('generates a summary, saves it, and reuses it until the lead changes', async () => {
    const lead = await firstLead('Quote Sent');
    expect(await api().ai.summary({ id: lead.id })).toEqual({ status: 'none' });

    const first = await api().ai.generateSummary({ id: lead.id });
    expect(first).toMatchObject({ status: 'ready', model: 'fake-model', cached: false });
    expect(await api().ai.summary({ id: lead.id })).toMatchObject({ status: 'ready', cached: true });
    expect(await api().ai.generateSummary({ id: lead.id })).toMatchObject({ status: 'ready', cached: true });
    expect(sent).toHaveLength(1);

    // A change to the lead makes the saved summary out of date.
    await api().leads.addNote({ id: lead.id, text: 'Client asked for a lower excess.' });
    expect(await api().ai.summary({ id: lead.id })).toEqual({ status: 'none' });
    await api().ai.generateSummary({ id: lead.id });
    expect(sent).toHaveLength(2);
  });

  it('stops at the daily limit', async () => {
    const leads = (await api().leads.list()).slice(0, 3);
    const limited = api({ model: fake, dailyLimit: 2 });
    expect((await limited.ai.generateSummary({ id: leads[0].id })).status).toBe('ready');
    expect((await limited.ai.generateSummary({ id: leads[1].id })).status).toBe('ready');
    expect(await limited.ai.generateSummary({ id: leads[2].id })).toMatchObject({ status: 'unavailable', reason: 'daily_limit' });
    expect(sent).toHaveLength(2);
  });

  it('reports a refusal, an error, or an answer that fails its checks, and saves none of them', async () => {
    const lead = await firstLead('Signed');
    reply = () => ({ kind: 'refused' });
    expect(await api().ai.generateSummary({ id: lead.id })).toMatchObject({ status: 'unavailable', reason: 'refused' });

    reply = () => Promise.reject(new Error('network down'));
    expect(await api().ai.generateSummary({ id: lead.id })).toMatchObject({
      status: 'unavailable',
      reason: 'failed',
      message: "The AI summary couldn't be generated.",
    });

    reply = (facts) => ({ kind: 'ok', output: { ...(goodAnswer(facts) as { output: AiSummary }).output, summary: 'Signed with $999,999 bound.' } });
    expect(await api().ai.generateSummary({ id: lead.id })).toMatchObject({ status: 'unavailable', reason: 'failed' });
    expect(await api().ai.summary({ id: lead.id })).toEqual({ status: 'none' });
  });

  it('is off without an API key', async () => {
    const lead = await firstLead('Cold');
    expect(await api({ model: null, dailyLimit: 50 }).ai.generateSummary({ id: lead.id })).toMatchObject({
      status: 'unavailable',
      reason: 'not_configured',
    });
  });
});

describe('what is sent to the model', () => {
  it('never includes names, emails, phone numbers or addresses, even from notes', async () => {
    const lead = await firstLead('Quote Sent');
    const first = lead.contactName.split(' ')[0];
    await api().leads.addNote({
      id: lead.id,
      text: `Spoke to ${first} at ${lead.clientName}. Email ${lead.contactEmail}, mobile 0412 555 019, or call ${lead.contactPhone}. See https://example.com/quote`,
    });
    await api().ai.generateSummary({ id: lead.id });

    const payload = JSON.stringify(sent[0]);
    for (const secret of [lead.clientName, lead.contactName, first, lead.contactEmail, lead.contactPhone, '0412 555 019', lead.address, 'example.com']) {
      expect(payload).not.toContain(secret);
    }
    expect(sent[0].notes[0]).toBe('Spoke to [contact] at [client]. Email [email], mobile [phone], or call [phone]. See [link]');
    expect(Object.keys(sent[0])).not.toContain('contactName');
  });

  it('works out the figures, so the model never has to', () => {
    const lead: Lead = {
      id: 'LD-1', clientName: 'Test Co Pty Ltd', entityType: 'Pty Ltd', contactName: 'Sam Test', contactEmail: 's@example.com',
      contactPhone: '(07) 5550 0000', address: '1 Test St', city: 'Brisbane', state: 'QLD', industry: 'Construction',
      annualRevenue: 2_100_000, employees: 12, broker: 'Ava', status: 'Quote Sent', createdDate: '2027-01-10',
      statusChangedDate: '2027-02-01', signedDate: null, insuranceType: 'Public & Products Liability', premium: 6300,
    };
    expect(leadFacts(lead, today)).toMatchObject({
      revenueBand: 'Medium', daysInStage: 28, daysSinceCreated: 50, followUpLimitDays: 14, overdue: true, premiumKind: 'quoted',
    });
  });

  it('leaves ordinary text in notes alone', () => {
    const lead = { clientName: 'Harbour Lights Pty Ltd', contactName: 'Jo Rivera', address: '1 Wharf Rd' } as Lead;
    expect(scrub('Quote for $4,500 sent on 3 March, 12 staff.', lead)).toBe('Quote for $4,500 sent on 3 March, 12 staff.');
    expect(scrub('Harbour Lights wants cover by Friday.', lead)).toBe('[client] wants cover by Friday.');
  });
});

describe('checkSummary', () => {
  const facts = { premium: 6300, annualRevenue: 2_100_000, employees: 12, daysInStage: 28, daysSinceCreated: 50, followUpLimitDays: 14 } as LeadFacts;
  const answer = (summary: string): AiSummary => ({ summary, nextStep: 'Call them.', flags: [] });

  it('accepts figures from the lead, written in full or shortened', () => {
    expect(checkSummary(answer('A $2.1M business with 12 staff; a $6,300 quote has been open 28 days (limit 14 days).'), facts)).toEqual([]);
    expect(checkSummary(answer('Revenue of about $2.1 million and a $6.3k quote.'), facts)).toEqual([]);
  });

  it('rejects figures that are not in the data', () => {
    expect(checkSummary(answer('A $7,500 quote, open for 40 days, at a firm of 30 staff.'), facts)).toEqual([
      "amount $7,500 is not in the lead's data",
      `"40 days" doesn't match the lead's dates`,
      `"30 staff" doesn't match the staff count`,
    ]);
  });
});
