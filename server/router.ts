/**
 * The API. Every input is checked with Zod before it reaches the database, and the lead
 * rules from shared/leadOps.ts decide what each change does, exactly as in the browser.
 *
 * Every procedure except `health` needs a signed-in user (app.ts checks the token). What they
 * may see and do is decided here, on the server, from their role: a broker only ever reaches
 * their own leads, and leads outside someone's scope are "not found", as if they didn't exist.
 */
import { TRPCError, initTRPC } from '@trpc/server';
import { z } from 'zod';
import { parseLeadsCsv } from '../shared/csv';
import { toISODate } from '../shared/dates';
import { moveLead, newLead, nextLeadId, reassignLead } from '../shared/leadOps';
import { generateSampleLeads } from '../shared/sampleLeads';
import { INSURANCE_TYPES, STAGES } from '../shared/types';
import type { Db } from './db/client';
import type { DemoReset } from './demoReset';
import { NotFoundError, RuleError, addNote, changeLead, getLead, insertLead, leadIds, listLeads, replaceLeads } from './leads';
import { MAX_QUESTION_LENGTH } from './ai/questions';
import { USER_DAILY_LIMITS, aiSummaryFor, askPipeline, draftEmailFor, type AiConfig } from './ai/service';
import { listUsers, scopeOf, setRole, type User } from './users';

export interface Context {
  db: Db;
  /** The current time. Tests pass a fixed clock. */
  now: () => Date;
  /** AI features; off when missing. */
  ai?: AiConfig;
  /** The signed-in user, or null when the request had no valid token. */
  user: User | null;
  /** The nightly demo reset (DEMO_DAILY_RESET); off when missing. */
  demoReset?: DemoReset;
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

/**
 * Needs a signed-in user, and gives every procedure the user's scope of leads. With the nightly
 * reset on, the first signed-in request of the day restores the sample leads before going on.
 */
const signedIn = procedure.use(async ({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Please sign in.' });
  await ctx.demoReset?.(ctx.db, ctx.now());
  return next({ ctx: { user: ctx.user, scope: scopeOf(ctx.user) } });
});

const managerOnly = signedIn.use(({ ctx, next }) => {
  if (ctx.user.role !== 'manager') throw new TRPCError({ code: 'FORBIDDEN', message: 'Only a manager can do that.' });
  return next();
});

const notFound = (id: string) => new TRPCError({ code: 'NOT_FOUND', message: `Lead ${id} not found.` });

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

  /** Who is signed in, and what their role lets them do. */
  me: signedIn.query(({ ctx }) => ({ ...ctx.user, aiDailyLimit: (ctx.ai?.userLimits ?? USER_DAILY_LIMITS)[ctx.user.role], dailyReset: !!ctx.demoReset })),

  users: t.router({
    list: managerOnly.query(({ ctx }) => listUsers(ctx.db)),

    /** Sets someone's role. A broker is linked to the broker name on their leads. */
    setRole: managerOnly
      .input(
        z.discriminatedUnion('role', [
          z.object({ id: z.uuid(), role: z.literal('broker'), broker: name }),
          z.object({ id: z.uuid(), role: z.enum(['manager', 'visitor']) }),
        ]),
      )
      .mutation(async ({ ctx, input }) => {
        if (input.id === ctx.user.id) throw new TRPCError({ code: 'BAD_REQUEST', message: "You can't change your own role." });
        const user = await setRole(ctx.db, input.id, input.role, input.role === 'broker' ? input.broker : null);
        if (!user) throw new TRPCError({ code: 'NOT_FOUND', message: 'User not found.' });
        return user;
      }),
  }),

  leads: t.router({
    list: signedIn.query(({ ctx }) => listLeads(ctx.db, ctx.scope)),

    move: signedIn
      .input(
        z.object({
          id: leadId,
          status: z.enum(STAGES),
          insuranceType: z.enum(INSURANCE_TYPES).nullish(),
          premium: z.number().positive().max(10_000_000).nullish(),
          lostReason: optionalText.optional(),
        }),
      )
      .mutation(({ ctx, input: { id, ...move } }) => changeLead(ctx.db, id, (lead) => moveLead(lead, move, toISODate(ctx.now())), ctx.scope)),

    /** Managers only: a broker can't hand leads to (or take them from) someone else. */
    reassign: managerOnly
      .input(z.object({ id: leadId, broker: name }))
      .mutation(({ ctx, input }) => changeLead(ctx.db, input.id, (lead) => reassignLead(lead, input.broker), ctx.scope)),

    addNote: signedIn
      .input(z.object({ id: leadId, text: z.string().trim().min(1).max(2000) }))
      .mutation(({ ctx, input }) => addNote(ctx.db, input.id, input.text, ctx.scope)),

    /** A broker's new leads are always their own, whatever broker the form names. */
    create: signedIn.input(newLeadInput).mutation(async ({ ctx, input }) => {
      const id = nextLeadId(await leadIds(ctx.db));
      const broker = ctx.scope.all ? input.broker : ctx.scope.broker;
      return insertLead(ctx.db, newLead({ ...input, broker }, id, toISODate(ctx.now())));
    }),

    /** Replaces every lead with the leads in a CSV file. Nothing changes if no row is usable. */
    importCsv: managerOnly.input(z.object({ csv: z.string().max(5_000_000) })).mutation(async ({ ctx, input }) => {
      const { leads, errors } = parseLeadsCsv(input.csv);
      if (leads.length) await replaceLeads(ctx.db, leads);
      return { imported: leads.length, errors };
    }),

    /** Back to a fresh generated sample, dated from today. Saved AI summaries go with the old leads. */
    reset: managerOnly.mutation(async ({ ctx }) => {
      const leads = generateSampleLeads({ asOf: ctx.now() });
      await replaceLeads(ctx.db, leads);
      return { count: leads.length };
    }),
  }),

  ai: t.router({
    /** The saved AI summary for a lead, if it still matches the lead. Never calls the model. */
    summary: signedIn.input(z.object({ id: leadId })).query(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id, ctx.scope);
      if (!lead) throw notFound(input.id);
      return aiSummaryFor(ctx.db, ctx.ai ?? AI_OFF, ctx.user, lead, ctx.now(), false);
    }),

    /**
     * Generates an AI summary (or returns the saved one if the lead hasn't changed).
     * The browser sends only the lead ID: the server loads the lead and decides what is sent.
     */
    generateSummary: signedIn.input(z.object({ id: leadId })).mutation(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id, ctx.scope);
      if (!lead) throw notFound(input.id);
      return aiSummaryFor(ctx.db, ctx.ai ?? AI_OFF, ctx.user, lead, ctx.now(), true);
    }),

    /** A fresh follow-up email draft. Not saved: the broker edits and sends it themselves. */
    draftEmail: signedIn.input(z.object({ id: leadId })).mutation(async ({ ctx, input }) => {
      const lead = await getLead(ctx.db, input.id, ctx.scope);
      if (!lead) throw notFound(input.id);
      return draftEmailFor(ctx.db, ctx.ai ?? AI_OFF, ctx.user, lead, ctx.now());
    }),

    /**
     * Answers a plain-English question about the pipeline. Only the question goes to the model;
     * `broker` limits the answer to that broker's leads, as in their view of the app; a broker's
     * answers always cover only their own leads.
     */
    ask: signedIn
      .input(z.object({ question: z.string().trim().min(3).max(MAX_QUESTION_LENGTH), broker: z.string().max(100).nullable() }))
      .mutation(({ ctx, input }) => askPipeline(ctx.db, ctx.ai ?? AI_OFF, ctx.user, ctx.scope, input.question, input.broker, ctx.now())),
  }),
});

export type AppRouter = typeof appRouter;
