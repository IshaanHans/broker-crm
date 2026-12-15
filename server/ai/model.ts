/**
 * The call to Claude, shared by every AI feature: the lead's facts go in as JSON, and the
 * answer must come back in the feature's Zod schema.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';
import { EMAIL_SYSTEM, aiEmailSchema, type AiEmail } from './email';
import type { LeadFacts } from './facts';
import { SUMMARY_SYSTEM, aiSummarySchema, type AiSummary } from './summary';

export const AI_MODEL = 'claude-haiku-5-5';

export type ModelResult<T> = { kind: 'ok'; output: T } | { kind: 'refused' };

/** What the service needs from a model; the tests pass a fake one. */
export interface AiModel {
  id: string;
  summary(facts: LeadFacts): Promise<ModelResult<AiSummary>>;
  email(facts: LeadFacts): Promise<ModelResult<AiEmail>>;
}

export function claudeModel(client: Anthropic, id: string = AI_MODEL): AiModel {
  async function ask<S extends z.ZodType>(system: string, schema: S, facts: LeadFacts): Promise<ModelResult<z.infer<S>>> {
    const response = await client.messages.parse({
      model: id,
      max_tokens: 4000,
      system,
      messages: [{ role: 'user', content: JSON.stringify(facts, null, 2) }],
      // Short, well-defined tasks: low effort keeps them quick and cheap.
      output_config: { effort: 'low', format: zodOutputFormat(schema) },
    });
    if (response.stop_reason === 'refusal') return { kind: 'refused' };
    if (response.stop_reason === 'max_tokens') throw new Error('The answer was cut off.');
    if (!response.parsed_output) throw new Error("The answer didn't match the expected format.");
    return { kind: 'ok', output: response.parsed_output };
  }
  return {
    id,
    summary: (facts) => ask(SUMMARY_SYSTEM, aiSummarySchema, facts),
    email: (facts) => ask(EMAIL_SYSTEM, aiEmailSchema, facts),
  };
}
