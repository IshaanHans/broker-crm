/**
 * The API. Every input is checked with Zod before it reaches the database, and the lead
 * rules from shared/leadOps.ts decide what each change does, exactly as in the browser.
 *
 * There is no sign-in yet, so every caller sees every lead (the "Management (all)" view).
 * Phase 4 adds Microsoft sign-in and limits brokers to their own leads.
 */
import { TRPCError, initTRPC } from '@trpc/server';
import { z } from 'zod';
import { parseLeadsCsv } from '../shared/csv';
import { toISODate } from '../shared/dates';
import { moveLead, newLead, nextLeadId, reassignLead } from '../shared/leadOps';
import { generateSampleLeads } from '../shared/sampleLeads';
import { INSURANCE_TYPES, STAGES } from '../shared/types';
import type { Db } from './db/client';
import { NotFoundError, RuleError, addNote, changeLead, getLead, insertLead, leadIds, listLeads, replaceLeads } from './leads';
import { MAX_QUESTION_LENGTH } from './ai/questions';
import { aiSummaryFor, askPipeline, draftEmailFor, type AiConfig } from './ai/service';

export interface Context {
  db: Db;
  /** The current time. Tests pass a fixed clock. */
  now: () => Date;
  /** AI features; off when missing. */
  ai?: AiConfig;
}

const AI_OFF: AiConfig = { model: null, dailyLimit: 0 };

const t = initTRPC.context<Context>().create();

/** Turns the lead layer's errors into the right API errors. */
const procedure = t.procedure.use(async ({ next }) => {
  const result = await next();
  if (!result.ok) {
    const cause = result.error.cause;
    if (cause instanceof NotFoundError) throw new TRPCError({ code: 'NOT_FOUND', message: cause.message });
    if (cause instanceof RuleError) throw new TRPCError({ code: 'BAD_REQUEST', message: cause.message });
  }
  return result;
});

const leadId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Not a lead ID');
const name = z.string().trim().min(1).max(120);
const optionalText = z.string().trim().max(200);

const newLeadInput = z.object({
  clientName: name,
  entityType: z.enum(['Pty Ltd', 'Sole Trader']),
  contactName: name,
  contactEmail: z.email().max(200),
  contactPhone: optionalText,
  address: optionalText,
  city: name,
  state: z.enum(['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA']),
  industry: name,
  annualRevenue: z.number().int().min(0).max(1e12),
  employees: z.number().int().min(0).max(1e6),
  broker: name,
});

export const appRouter = t.router({
  health: procedure.query(() => ({ ok: true })),

  leads: t.router({
    list: procedure.query(({ ctx }) => listLeads(ctx.db)),

    move: procedure
      .input(
        z.object({
          id: leadId,
          status: z.enum(STAGES),
          insuranceType: z.enum(INSURANCE_TYPES).nullish(),
          premium: z.number().positive().max(10_000_000).nullish(),
          lostReason: optionalText.optional(),
        }),
      )
      .mutation(({ ctx, input: { id, ...move } }) => changeLead(ctx.db, id, (lead) => moveLead(lead, move, toISODate(ctx.now())))),

    reassign: procedure
      .input(z.object({ id: leadId, broker: name }))
      .mutation(({ ctx, input }) => changeLead(ctx.db, input.id, (lead) => reassignLead(lead, input.broker))),

    addNote: procedure
      .input(z.object({ id: leadId, text: z.string().trim().min(1).max(2000) }))
      .mutation(({ ctx, input }) => addNote(ctx.db, input.id, input.text)),

    create: procedure.input(newLeadInput).mutation(async ({ ctx, input }) => {
      const id = nextLeadId(await leadIds(ctx.db));
      return insertLead(ctx.db, newLead(input, id, toISODate(ctx.now())));
    }),

    /** Replaces every lead with the leads in a CSV file. Nothing changes if no row is usable. */
    importCsv: procedure.input(z.object({ csv: z.string().max(5_000_000) })).mutation(async ({ ctx, input }) => {
      const { leads, errors } = parseLeadsCsv(input.csv);
      if (leads.length) await replaceLeads(ctx.db, leads);
      return { imported: leads.length, errors };
    }),

    /** Back to a fresh generated sample, dated from today. Saved AI summaries go with the old leads. */
    reset: procedure.mutation(async ({ ctx }) => {
      const leads = generateSampleLeads({ asOf: ctx.now() });
      await replaceLeads(ctx.db, leads);
      return { count: leads.length };
    }),
  }),

  ai: t.router({
    /** The saved AI summary for a lead, if it still matches the lead. Never calls the model. */
    summary: procedure.input(z.object({ id: leadId })).query(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id);
      if (!lead) throw new TRPCError({ code: 'NOT_FOUND', message: `Lead ${input.id} not found.` });
      return aiSummaryFor(ctx.db, ctx.ai ?? AI_OFF, lead, ctx.now(), false);
    }),

    /**
     * Generates an AI summary (or returns the saved one if the lead hasn't changed).
     * The browser sends only the lead ID: the server loads the lead and decides what is sent.
     */
    generateSummary: procedure.input(z.object({ id: leadId })).mutation(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id);
      if (!lead) throw new TRPCError({ code: 'NOT_FOUND', message: `Lead ${input.id} not found.` });
      return aiSummaryFor(ctx.db, ctx.ai ?? AI_OFF, lead, ctx.now(), true);
    }),

    /** A fresh follow-up email draft. Not saved: the broker edits and sends it themselves. */
    draftEmail: procedure.input(z.object({ id: leadId })).mutation(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id);
      if (!lead) throw new TRPCError({ code: 'NOT_FOUND', message: `Lead ${input.id} not found.` });
      return draftEmailFor(ctx.db, ctx.ai ?? AI_OFF, lead, ctx.now());
    }),

    /**
     * Answers a plain-English question about the pipeline. Only the question goes to the model;
     * `broker` limits the answer to that broker's leads, as in their view of the app.
     */
    ask: procedure
      .input(z.object({ question: z.string().trim().min(3).max(MAX_QUESTION_LENGTH), broker: z.string().max(100).nullable() }))
      .mutation(({ ctx, input }) => askPipeline(ctx.db, ctx.ai ?? AI_OFF, input.question, input.broker, ctx.now())),
  }),
});

export type AppRouter = typeof appRouter;
