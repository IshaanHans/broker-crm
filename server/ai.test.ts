import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Lead } from '../shared/types';
import { openDatabase, type Database } from './db/client';
import { aiQuestions, aiUsage, aiUserUsage } from './db/schema';
import { makeUser } from './testing';
import type { User } from './users';
import type { LeadFacts } from './ai/facts';
import { leadFacts, scrub } from './ai/facts';
import type { AiConfig } from './ai/service';
import { checkEmail, fillEmail, type AiEmail } from './ai/email';
import type { AiModel, ModelResult } from './ai/model';
import type { PipelineQuery, QuestionInput } from './ai/questions';
import { checkSummary, type AiSummary } from './ai/summary';
import { summarise } from '../src/lib/metrics';
import { appRouter } from './router';

// No real API calls: a fake model records what it was sent and returns a canned answer.
const today = new Date(2027, 2, 1); // 1 Mar 2027
let database: Database;
let sent: LeadFacts[];
let reply: (facts: LeadFacts) => ModelResult<AiSummary> | Promise<ModelResult<AiSummary>>;
let emailReply: (facts: LeadFacts) => ModelResult<AiEmail> | Promise<ModelResult<AiEmail>>;
let asked: QuestionInput[];
let queryReply: PipelineQuery;

const fake: AiModel = {
  id: 'fake-model',
  async summary(facts) {
    sent.push(facts);
    return reply(facts);
  },
  async email(facts) {
    sent.push(facts);
    return emailReply(facts);
  },
  async question(input) {
    asked.push(input);
    return { kind: 'ok', output: queryReply };
  },
};

/** A query with no filters; tests override what they need. */
const query = (q: Partial<Omit<PipelineQuery, 'filters'>> & { filters?: Partial<PipelineQuery['filters']> } = {}): PipelineQuery => ({
  answerable: true,
  reason: '',
  title: 'Test',
  metric: 'leads',
  groupBy: 'none',
  sort: 'highest',
  listOrder: 'premium',
  limit: null,
  ...q,
  filters: {
    stages: [], brokers: [], insuranceTypes: [], industries: [], states: [], lostReasons: [],
    overdueOnly: false, createdFrom: null, createdTo: null, signedFrom: null, signedTo: null,
    ...q.filters,
  },
});
const goodEmail = (facts: LeadFacts): ModelResult<AiEmail> => ({
  kind: 'ok',
  output: {
    subject: `Your ${facts.insuranceType ?? 'insurance'} quote`,
    body: `Hi {{firstName}},\n\nIt's {{brokerName}} from {{brokerageName}}, just following up on the quote for {{businessName}}${facts.premiumText ? ` at ${facts.premiumText}` : ''}. Happy to answer any questions.\n\nKind regards,\n{{brokerName}}`,
  },
});
const goodAnswer = (facts: LeadFacts): ModelResult<AiSummary> => ({
  kind: 'ok',
  output: {
    summary: `A ${facts.revenueBand.toLowerCase()} ${facts.industry} business in ${facts.state}. It has been at ${facts.stage} for ${facts.daysInStage} days.`,
    nextStep: 'Call the client to follow up.',
    flags: [{ tone: 'info', text: 'Worth a follow-up call' }],
  },
});

let manager: User;
const api = (ai: AiConfig = { model: fake, dailyLimit: 5 }, user: User = manager) => appRouter.createCaller({ db: database.db, now: () => today, ai, user });

beforeAll(async () => {
  database = await openDatabase();
  manager = await makeUser(database.db, 'manager');
});
afterAll(() => database.close());
beforeEach(async () => {
  sent = [];
  reply = goodAnswer;
  emailReply = goodEmail;
  asked = [];
  queryReply = query();
  await database.db.delete(aiQuestions);
  await api().leads.reset();
  await database.db.delete(aiUsage); // each test starts with fresh daily allowances
  await database.db.delete(aiUserUsage);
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
      message: "The AI summary couldn't be written.",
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
      revenueBand: 'Medium', daysInStage: 28, daysSinceCreated: 50, followUpLimitDays: 14, overdue: true, daysOverdue: 14, premiumKind: 'quoted',
    });
    expect(leadFacts({ ...lead, statusChangedDate: '2027-02-15' }, today)).toMatchObject({ daysInStage: 14, overdue: false, daysOverdue: null });
    expect(leadFacts({ ...lead, status: 'Signed', signedDate: '2027-02-01' }, today)).toMatchObject({ followUpLimitDays: null, daysOverdue: null });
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

  describe('days overdue', () => {
    const late = { ...facts, daysInStage: 31, daysOverdue: 17 } as LeadFacts;

    it.each([
      'The quote is 17 days overdue for follow-up.',
      'At 31 days it is 17 days past the 14-day limit.',
      'Follow-up is overdue by 17 days.',
      'It has exceeded the 14-day limit by 17 days.',
    ])('accepts %j', (text) => {
      expect(checkSummary(answer(text), late)).toEqual([]);
      expect(checkSummary({ ...answer('A quote.'), flags: [{ tone: 'warning', text }] }, late)).toEqual([]);
    });

    it.each([
      ['The quote was sent 17 days ago and is overdue.', '17 days'],
      ['It has sat at Quote Sent for 17 days.', '17 days'],
      ['The quote is 18 days overdue.', '18 days'],
    ])('rejects %j', (text, figure) => {
      expect(checkSummary(answer(text), late)).toEqual([`"${figure}" doesn't match the lead's dates`]);
    });

    it('rejects it when the lead is not overdue', () => {
      expect(checkSummary(answer('The quote is 17 days overdue.'), { ...facts, daysInStage: 5, daysOverdue: null })).toHaveLength(1);
    });
  });
});

describe('ai.draftEmail', () => {
  it('fills in the real names only after the model has answered', async () => {
    const lead = (await api().leads.list()).find((l) => l.status === 'Quote Sent' && l.entityType === 'Pty Ltd')!;
    const result = await api().ai.draftEmail({ id: lead.id });
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.email.body).toContain(`Hi ${lead.contactName.split(' ')[0]},`);
    expect(result.email.body).toContain(lead.clientName);
    expect(result.email.body).toContain(`from Example Insurance Brokers`);
    expect(result.email.body.endsWith(lead.broker)).toBe(true);
    expect(result.email.body).not.toContain('{{');

    const payload = JSON.stringify(sent[0]);
    for (const secret of [lead.clientName, lead.contactName, lead.contactEmail, lead.broker]) expect(payload).not.toContain(secret);
  });

  it('writes "your business" instead of a sole trader\'s own name', async () => {
    const lead = (await api().leads.list()).find((l) => l.status === 'Quote Sent' && l.entityType === 'Sole Trader')!;
    expect(lead.clientName).toBe(lead.contactName); // a sole trader's business name is their own name
    const result = await api().ai.draftEmail({ id: lead.id });
    expect(result.status === 'ready' && result.email.body).toContain('following up on the quote for your business');
    expect(result.status === 'ready' && result.email.body).not.toContain(lead.clientName);
  });

  it('capitalises "your business" at the start of a sentence', () => {
    const soleTrader = { entityType: 'Sole Trader', clientName: 'Liam Gupta', contactName: 'Liam Gupta', broker: 'Chloe Tan' } as Lead;
    const out = fillEmail({ subject: '{{businessName}}: your quote', body: 'Hi {{firstName}}. {{businessName}} is covered.\n{{businessName}} and more, for {{businessName}}.' }, soleTrader);
    expect(out).toEqual({ subject: 'Your business: your quote', body: 'Hi Liam. Your business is covered.\nYour business and more, for your business.' });
  });

  it('names the brokerage from the server settings', async () => {
    const lead = await firstLead('Cold');
    const result = await api({ model: fake, dailyLimit: 5, brokerageName: 'Harbour Lane Brokers' }).ai.draftEmail({ id: lead.id });
    expect(result.status === 'ready' && result.email.body).toContain(`${lead.broker} from Harbour Lane Brokers`);
    expect(JSON.stringify(sent)).not.toContain('Harbour Lane');
  });

  it('writes a fresh draft each time, sharing the daily limit with summaries', async () => {
    const lead = await firstLead('Cold');
    const limited = api({ model: fake, dailyLimit: 3 });
    await limited.ai.generateSummary({ id: lead.id });
    expect((await limited.ai.draftEmail({ id: lead.id })).status).toBe('ready');
    expect((await limited.ai.draftEmail({ id: lead.id })).status).toBe('ready');
    expect(sent).toHaveLength(3);
    expect(await limited.ai.draftEmail({ id: lead.id })).toMatchObject({ status: 'unavailable', reason: 'daily_limit' });
  });

  it('rejects drafts that fail their checks, and reports refusals', async () => {
    const lead = await firstLead('Signed');
    emailReply = () => ({ kind: 'ok', output: { subject: 'Hello', body: 'Hi {{firstName}}, from {{brokerName}}. Call me on 0412 555 019. {{managerName}}' } });
    expect(await api().ai.draftEmail({ id: lead.id })).toMatchObject({
      status: 'unavailable',
      reason: 'failed',
      message: "The AI email draft didn't pass its checks, so it wasn't shown.",
    });
    emailReply = () => ({ kind: 'refused' });
    expect(await api().ai.draftEmail({ id: lead.id })).toMatchObject({ status: 'unavailable', reason: 'refused' });
  });

  it('never tells the client how overdue the follow-up is', async () => {
    const lead = (await api().leads.list()).find((l) => l.status === 'Quote Sent' && (leadFacts(l, today).daysOverdue ?? 0) > 16)!;
    const { daysOverdue } = leadFacts(lead, today);
    emailReply = () => ({ kind: 'ok', output: { subject: 'Your quote', body: `Hi {{firstName}}, my follow-up is ${daysOverdue} days overdue. {{brokerName}}` } });
    expect(await api().ai.draftEmail({ id: lead.id })).toMatchObject({ status: 'unavailable', reason: 'failed' });
    expect(sent[0].daysOverdue).toBeNull();
  });

  it('is off without an API key', async () => {
    const lead = await firstLead('Cold');
    expect(await api({ model: null, dailyLimit: 50 }).ai.draftEmail({ id: lead.id })).toMatchObject({ reason: 'not_configured' });
  });
});

describe('checkEmail', () => {
  const facts = { premium: 6300, annualRevenue: 2_100_000, employees: 12, daysInStage: 28, daysSinceCreated: 50, followUpLimitDays: 14 } as LeadFacts;
  const email = (body: string, subject = 'Your quote'): AiEmail => ({ subject, body });

  it('accepts a draft with the allowed placeholders and real figures', () => {
    expect(checkEmail(email('Hi {{firstName}},\n\nThe quote for {{businessName}} is $6,300.\n\nThanks,\n{{brokerName}}\n{{brokerageName}}'), facts)).toEqual([]);
  });

  it('rejects unknown placeholders, contact details and made-up figures', () => {
    expect(
      checkEmail(email('Hi {{firstName}}, {{ discount }} off $5,000! Email me at sam@example.com or see www.example.com.\n{{brokerName}}', 'A {{offer}}'), facts),
    ).toEqual([
      'unknown placeholder {{offer}}',
      'unknown placeholder {{ discount }}',
      'contains an email address',
      'contains a link',
      "amount $5,000 is not in the lead's data",
    ]);
    expect(checkEmail(email('Hello there, call (02) 9555 0199.'), facts)).toEqual([
      'no greeting with {{firstName}}',
      'no sign-off with {{brokerName}}',
      'contains a phone number',
    ]);
  });
});

describe('ai.ask', () => {
  const ask = (question: string, broker: string | null = null, ai?: AiConfig) => api(ai).ai.ask({ question, broker });

  it('sends only the question and the allowed values, never lead data', async () => {
    const leads = await api().leads.list();
    await ask('How many leads do we have?');
    const payload = JSON.stringify(asked[0]);
    expect(Object.keys(asked[0]).sort()).toEqual(['brokers', 'industries', 'insuranceTypes', 'lostReasons', 'question', 'stages', 'states', 'today']);
    for (const l of leads.slice(0, 20)) for (const secret of [l.clientName, l.contactName, l.contactEmail]) expect(payload).not.toContain(secret);
    expect(asked[0].today).toBe('2027-03-01');
  });

  it("works out figures with the dashboard's own calculations", async () => {
    const leads = await api().leads.list();
    queryReply = query({ metric: 'boundPremium', groupBy: 'broker', limit: 3 });
    const result = await ask('Top 3 brokers by bound premium');
    expect(result.status).toBe('ready');
    if (result.status !== 'ready' || result.answer.kind !== 'groups') throw new Error('expected groups');
    const expected = [...new Set(leads.map((l) => l.broker))]
      .map((b) => ({ label: b, value: summarise(leads.filter((l) => l.broker === b), today).boundPremium }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 3);
    expect(result.answer.rows.map(({ label, value }) => ({ label, value }))).toEqual(expected);
    expect(result.answer.more).toBe(new Set(leads.map((l) => l.broker)).size - 3);
    expect(result.format).toBe('money');
    expect(result.readAs).toEqual(['Bound premium: total premium on signed leads', 'By broker']);
  });

  it('lists leads, and limits a broker to their own leads', async () => {
    const leads = await api().leads.list();
    const broker = leads[0].broker;
    const other = leads.find((l) => l.broker !== broker)!.broker;
    queryReply = query({ metric: 'list', listOrder: 'premium', filters: { stages: ['Quote Sent'], brokers: [other] } });
    const result = await ask('Which quotes are biggest?', broker);
    if (result.status !== 'ready' || result.answer.kind !== 'leads') throw new Error('expected leads');
    const mine = leads.filter((l) => l.broker === broker && l.status === 'Quote Sent');
    expect(result.answer.total).toBe(mine.length);
    expect(result.answer.leads.every((l) => l.broker === broker)).toBe(true);
    const premiums = result.answer.leads.map((l) => l.premium ?? 0);
    expect(premiums).toEqual([...premiums].sort((a, b) => b - a));
    expect(result.readAs).toContain(`${broker}'s leads only`);
  });

  it('reuses the saved query for the same question on the same day, without using the limit', async () => {
    const limited = { model: fake, dailyLimit: 1 };
    expect(await ask('How many leads?', null, limited)).toMatchObject({ status: 'ready', cached: false });
    expect(await ask('  how many LEADS? ', null, limited)).toMatchObject({ status: 'ready', cached: true });
    expect(asked).toHaveLength(1);
    expect(await ask('How many signed?', null, limited)).toMatchObject({ status: 'unavailable', reason: 'daily_limit' });
  });

  it('rejects queries with values that are not in the data, and passes on unanswerable questions', async () => {
    queryReply = query({ filters: { brokers: ['Nobody Real'], createdFrom: 'last week' } });
    expect(await ask('Leads for Nobody Real')).toMatchObject({ status: 'unavailable', reason: 'failed' });

    queryReply = query({ answerable: false, reason: 'Claims are not in the pipeline data.' });
    expect(await ask('How many claims did we pay?')).toEqual({ status: 'unanswerable', reason: 'Claims are not in the pipeline data.' });
  });

  it('is off without an API key', async () => {
    expect(await ask('How many leads?', null, { model: null, dailyLimit: 50 })).toMatchObject({ reason: 'not_configured' });
  });
});
