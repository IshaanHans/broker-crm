/**
 * Getting an AI summary for a lead: reuse the saved one if nothing has changed, otherwise
 * check the daily limit, ask the model, check the answer and save it.
 * Every failure becomes a plain reason the app can show beside the rule-based summary.
 */
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { eq, sql } from 'drizzle-orm';
import { toISODate } from '../../shared/dates';
import type { Lead } from '../../shared/types';
import type { Db } from '../db/client';
import { aiSummaries, aiUsage } from '../db/schema';
import { leadFacts } from './facts';
import { PROMPT_VERSION, aiSummarySchema, checkSummary, type AiSummary, type SummaryModel } from './summary';

export interface AiConfig {
  /** null when no API key is set: AI features are off. */
  model: SummaryModel | null;
  /** The most AI requests allowed per day, across everyone. */
  dailyLimit: number;
}

export type AiSummaryResult =
  | { status: 'ready'; summary: AiSummary; model: string; generatedAt: string; cached: boolean }
  /** Nothing saved for the lead as it is now, and generating wasn't asked for. */
  | { status: 'none' }
  | { status: 'unavailable'; reason: 'not_configured' | 'daily_limit' | 'refused' | 'failed'; message: string };

const unavailable = (reason: Extract<AiSummaryResult, { status: 'unavailable' }>['reason'], message: string): AiSummaryResult => ({
  status: 'unavailable',
  reason,
  message,
});

/** Takes one request from today's allowance; false if the limit is already reached. */
async function takeFromDailyLimit(db: Db, today: string, limit: number): Promise<boolean> {
  if (limit <= 0) return false;
  const rows = await db
    .insert(aiUsage)
    .values({ day: today, requests: 1 })
    .onConflictDoUpdate({ target: aiUsage.day, set: { requests: sql`${aiUsage.requests} + 1` }, setWhere: sql`${aiUsage.requests} < ${limit}` })
    .returning({ requests: aiUsage.requests });
  return rows.length > 0;
}

export async function aiSummaryFor(db: Db, ai: AiConfig, lead: Lead, now: Date, generate: boolean): Promise<AiSummaryResult> {
  if (!ai.model) return unavailable('not_configured', 'AI summaries are turned off: the server has no API key.');
  const facts = leadFacts(lead, now);
  const inputHash = createHash('sha256').update(JSON.stringify({ v: PROMPT_VERSION, model: ai.model.id, facts })).digest('hex');

  const [saved] = await db.select().from(aiSummaries).where(eq(aiSummaries.leadId, lead.id));
  if (saved && saved.inputHash === inputHash) {
    const parsed = aiSummarySchema.safeParse(saved.output);
    if (parsed.success) {
      return { status: 'ready', summary: parsed.data, model: saved.model, generatedAt: saved.createdAt.toISOString(), cached: true };
    }
  }
  if (!generate) return { status: 'none' };

  if (!(await takeFromDailyLimit(db, toISODate(now), ai.dailyLimit))) {
    return unavailable('daily_limit', `Today's limit of ${ai.dailyLimit} AI summaries has been reached. It resets tomorrow.`);
  }

  let output: AiSummary;
  try {
    const result = await ai.model.generate(facts);
    if (result.kind === 'refused') return unavailable('refused', 'The model declined to summarise this lead.');
    output = result.output;
  } catch (e) {
    // Log the detail on the server; the browser gets a plain message without internals.
    const detail = e instanceof Anthropic.APIError ? `API error ${e.status}` : e instanceof Error ? e.message : String(e);
    console.error(`AI summary for ${lead.id} failed:`, detail);
    return unavailable('failed', e instanceof Anthropic.RateLimitError ? 'The AI service is busy. Try again in a minute.' : "The AI summary couldn't be generated.");
  }

  const problems = checkSummary(output, facts);
  if (problems.length) {
    console.warn(`AI summary for ${lead.id} failed its checks:`, problems);
    return unavailable('failed', "The AI summary didn't pass its checks, so it wasn't shown.");
  }

  const createdAt = new Date();
  await db
    .insert(aiSummaries)
    .values({ leadId: lead.id, inputHash, model: ai.model.id, output, createdAt })
    .onConflictDoUpdate({ target: aiSummaries.leadId, set: { inputHash, model: ai.model.id, output, createdAt } });
  return { status: 'ready', summary: output, model: ai.model.id, generatedAt: createdAt.toISOString(), cached: false };
}
