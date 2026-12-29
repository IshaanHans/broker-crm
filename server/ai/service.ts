/**
 * Running the AI features for a lead: check the daily limit, ask the model, check the answer.
 * Summaries are saved and reused until the lead changes; email drafts are fresh each time.
 * Every failure becomes a plain reason the app can show.
 */
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { eq, sql } from 'drizzle-orm';
import { toISODate } from '../../shared/dates';
import type { Lead } from '../../shared/types';
import type { Db } from '../db/client';
import { listLeads } from '../leads';
import { aiQuestions, aiSummaries, aiUsage, aiUserUsage } from '../db/schema';
import type { Role, Scope, User } from '../users';
import { checkEmail, fillEmail, type AiEmail } from './email';
import { leadFacts, type LeadFacts } from './facts';
import type { AiModel, ModelResult } from './model';
import {
  MAX_QUESTION_LENGTH,
  METRICS,
  QUESTION_PROMPT_VERSION,
  checkQuery,
  describeQuery,
  pipelineQuerySchema,
  questionInput,
  runQuery,
  type Answer,
  type MetricFormat,
  type PipelineQuery,
} from './questions';
import { PROMPT_VERSION, aiSummarySchema, checkSummary, type AiSummary } from './summary';

export interface AiConfig {
  /** null when no API key is set: AI features are off. */
  model: AiModel | null;
  /** The most AI requests allowed per day, across everyone and every feature. */
  dailyLimit: number;
  /** The most AI requests each person may make per day, by role. Default: USER_DAILY_LIMITS. */
  userLimits?: Record<Role, number>;
  /** The brokerage named in email drafts; filled in by the server, never sent to the model. */
  brokerageName?: string;
}

type Unavailable = { status: 'unavailable'; reason: 'not_configured' | 'daily_limit' | 'refused' | 'failed'; message: string };

export type AiSummaryResult =
  | { status: 'ready'; summary: AiSummary; model: string; generatedAt: string; cached: boolean }
  /** Nothing saved for the lead as it is now, and generating wasn't asked for. */
  | { status: 'none' }
  | Unavailable;

export type AiAnswerResult =
  | { status: 'ready'; title: string; readAs: string[]; format: MetricFormat; answer: Answer; model: string; cached: boolean }
  /** The question can't be answered from the pipeline data; reason is the model's own words. */
  | { status: 'unanswerable'; reason: string }
  | Unavailable;

export type AiEmailResult = { status: 'ready'; email: AiEmail; model: string } | Unavailable;

/** Each person's own daily AI allowance, on top of the overall daily limit. */
export const USER_DAILY_LIMITS: Record<Role, number> = { manager: 50, broker: 20, visitor: 5 };

const unavailable = (reason: Unavailable['reason'], message: string): Unavailable => ({ status: 'unavailable', reason, message });

class LimitReached extends Error {
  constructor(readonly which: 'user' | 'overall') {
    super(which);
  }
}

/**
 * Takes one request from the person's allowance and from the overall one, in one transaction:
 * both are counted or neither is. Each count only goes up while it's under its limit, so two
 * requests at once can't both take the last one.
 */
async function takeFromDailyLimits(db: Db, today: string, user: User, userLimit: number, overallLimit: number): Promise<'ok' | 'user' | 'overall'> {
  if (userLimit <= 0) return 'user';
  if (overallLimit <= 0) return 'overall';
  try {
    await db.transaction(async (tx) => {
      const mine = await tx
        .insert(aiUserUsage)
        .values({ userId: user.id, day: today, requests: 1 })
        .onConflictDoUpdate({
          target: [aiUserUsage.userId, aiUserUsage.day],
          set: { requests: sql`${aiUserUsage.requests} + 1` },
          setWhere: sql`${aiUserUsage.requests} < ${userLimit}`,
        })
        .returning({ requests: aiUserUsage.requests });
      if (!mine.length) throw new LimitReached('user');
      const all = await tx
        .insert(aiUsage)
        .values({ day: today, requests: 1 })
        .onConflictDoUpdate({ target: aiUsage.day, set: { requests: sql`${aiUsage.requests} + 1` }, setWhere: sql`${aiUsage.requests} < ${overallLimit}` })
        .returning({ requests: aiUsage.requests });
      if (!all.length) throw new LimitReached('overall'); // rolls back the person's count too
    });
    return 'ok';
  } catch (e) {
    if (e instanceof LimitReached) return e.which;
    throw e;
  }
}

/** The steps every feature shares: daily limit, the model call, error handling and the checks. */
async function runModel<T>(
  db: Db,
  ai: AiConfig & { model: AiModel },
  user: User,
  now: Date,
  what: { name: string; about: string },
  call: () => Promise<ModelResult<T>>,
  check: (output: T) => string[],
): Promise<{ ok: true; output: T } | { ok: false; result: Unavailable }> {
  const userLimit = (ai.userLimits ?? USER_DAILY_LIMITS)[user.role];
  const taken = await takeFromDailyLimits(db, toISODate(now), user, userLimit, ai.dailyLimit);
  if (taken === 'user') {
    return { ok: false, result: unavailable('daily_limit', `You've used your ${userLimit} AI requests for today. They reset tomorrow.`) };
  }
  if (taken === 'overall') {
    return { ok: false, result: unavailable('daily_limit', `Today's limit of ${ai.dailyLimit} AI requests for the whole app has been reached. It resets tomorrow.`) };
  }
  let output: T;
  try {
    const result = await call();
    if (result.kind === 'refused') return { ok: false, result: unavailable('refused', `The model declined to write the ${what.name}.`) };
    output = result.output;
  } catch (e) {
    // Log the detail on the server; the browser gets a plain message without internals.
    const detail = e instanceof Anthropic.APIError ? `API error ${e.status}` : e instanceof Error ? e.message : String(e);
    console.error(`AI ${what.name} for ${what.about} failed:`, detail);
    const message = e instanceof Anthropic.RateLimitError ? 'The AI service is busy. Try again in a minute.' : `The AI ${what.name} couldn't be written.`;
    return { ok: false, result: unavailable('failed', message) };
  }
  const problems = check(output);
  if (problems.length) {
    console.warn(`AI ${what.name} for ${what.about} failed its checks:`, problems);
    return { ok: false, result: unavailable('failed', `The AI ${what.name} didn't pass its checks, so it wasn't shown.`) };
  }
  return { ok: true, output };
}

const turnedOff = (feature: string) => unavailable('not_configured', `AI ${feature} are turned off: the server has no API key.`);

export async function aiSummaryFor(db: Db, ai: AiConfig, user: User, lead: Lead, now: Date, generate: boolean): Promise<AiSummaryResult> {
  const model = ai.model;
  if (!model) return turnedOff('summaries');
  const facts = leadFacts(lead, now);
  const inputHash = createHash('sha256').update(JSON.stringify({ v: PROMPT_VERSION, model: model.id, facts })).digest('hex');

  const [saved] = await db.select().from(aiSummaries).where(eq(aiSummaries.leadId, lead.id));
  if (saved && saved.inputHash === inputHash) {
    const parsed = aiSummarySchema.safeParse(saved.output);
    if (parsed.success) {
      return { status: 'ready', summary: parsed.data, model: saved.model, generatedAt: saved.createdAt.toISOString(), cached: true };
    }
  }
  if (!generate) return { status: 'none' };

  const run = await runModel(db, { ...ai, model }, user, now, { name: 'summary', about: lead.id }, () => model.summary(facts), (out) => checkSummary(out, facts));
  if (!run.ok) return run.result;

  const output = run.output;
  const createdAt = new Date();
  await db
    .insert(aiSummaries)
    .values({ leadId: lead.id, inputHash, model: model.id, output, createdAt })
    .onConflictDoUpdate({ target: aiSummaries.leadId, set: { inputHash, model: model.id, output, createdAt } });
  return { status: 'ready', summary: output, model: model.id, generatedAt: createdAt.toISOString(), cached: false };
}

/** A fresh follow-up email draft, with the real names filled in after the checks pass. */
export async function draftEmailFor(db: Db, ai: AiConfig, user: User, lead: Lead, now: Date): Promise<AiEmailResult> {
  const model = ai.model;
  if (!model) return turnedOff('email drafts');
  // How overdue the broker is on a follow-up is no business of the client's, so the email never gets it.
  const facts: LeadFacts = { ...leadFacts(lead, now), daysOverdue: null };
  const run = await runModel(db, { ...ai, model }, user, now, { name: 'email draft', about: lead.id }, () => model.email(facts), (out) => checkEmail(out, facts));
  if (!run.ok) return run.result;
  return { status: 'ready', email: fillEmail(run.output, lead, ai.brokerageName), model: model.id };
}

/**
 * Answers a question about the pipeline. Claude turns the question into a query (saved, so the
 * same question asked again on the same day is free); the server runs it on the current data.
 * `broker` limits the answer to one broker's leads, as in their view of the app. A broker always
 * gets their own leads only, whatever `broker` says: the scope is applied before the query runs.
 */
export async function askPipeline(db: Db, ai: AiConfig, user: User, scope: Scope, question: string, requested: string | null, now: Date): Promise<AiAnswerResult> {
  const model = ai.model;
  if (!model) return turnedOff('questions');
  const broker = scope.all ? requested : scope.broker;
  const text = question.trim().replace(/\s+/g, ' ').slice(0, MAX_QUESTION_LENGTH);
  const leads = await listLeads(db, scope);
  const today = toISODate(now);
  const input = questionInput(text, today, leads);
  // Relative dates ("this month") depend on today, so a saved query is reused only on the same day.
  const key = createHash('sha256')
    .update(JSON.stringify({ v: QUESTION_PROMPT_VERSION, model: model.id, input: { ...input, question: text.toLowerCase() } }))
    .digest('hex');

  let query: PipelineQuery;
  let cached = false;
  const [saved] = await db.select().from(aiQuestions).where(eq(aiQuestions.key, key));
  const parsed = saved ? pipelineQuerySchema.safeParse(saved.query) : null;
  if (parsed?.success) {
    query = parsed.data;
    cached = true;
  } else {
    const run = await runModel(db, { ...ai, model }, user, now, { name: 'answer', about: `"${text}"` }, () => model.question(input), (q) => checkQuery(q, input));
    if (!run.ok) return run.result;
    query = run.output;
    await db
      .insert(aiQuestions)
      .values({ key, question: text, model: model.id, query, createdAt: new Date() })
      .onConflictDoUpdate({ target: aiQuestions.key, set: { query, model: model.id, createdAt: new Date() } });
  }
  if (!query.answerable) return { status: 'unanswerable', reason: query.reason || "That can't be answered from the pipeline data." };

  const scoped: PipelineQuery = broker ? { ...query, filters: { ...query.filters, brokers: [broker] } } : query;
  return {
    status: 'ready',
    title: query.title,
    readAs: describeQuery(scoped, broker),
    format: METRICS[query.metric].format,
    answer: runQuery(leads, scoped, now),
    model: model.id,
    cached,
  };
}
