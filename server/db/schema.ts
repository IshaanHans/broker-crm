/**
 * Database tables. Drizzle generates the SQL migrations in ./migrations from this file
 * (`npm run db:generate`), and the server applies them on startup.
 */
import { relations, sql } from 'drizzle-orm';
import { bigint, check, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { STAGES } from '../../shared/types';

export const leadStatus = pgEnum('lead_status', STAGES);
export const activityKind = pgEnum('activity_kind', ['note', 'status', 'broker', 'created']);

export const leads = pgTable(
  'leads',
  {
    id: text('id').primaryKey(),
    clientName: text('client_name').notNull(),
    entityType: text('entity_type').notNull(),
    contactName: text('contact_name').notNull(),
    contactEmail: text('contact_email').notNull(),
    contactPhone: text('contact_phone').notNull(),
    address: text('address').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    industry: text('industry').notNull(),
    annualRevenue: bigint('annual_revenue', { mode: 'number' }).notNull(),
    employees: integer('employees').notNull(),
    broker: text('broker').notNull(),
    status: leadStatus('status').notNull(),
    createdDate: date('created_date', { mode: 'string' }).notNull(),
    statusChangedDate: date('status_changed_date', { mode: 'string' }).notNull(),
    signedDate: date('signed_date', { mode: 'string' }),
    insuranceType: text('insurance_type'),
    premium: numeric('premium', { precision: 12, scale: 2, mode: 'number' }),
    lostFrom: leadStatus('lost_from'),
    lostReason: text('lost_reason'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('leads_broker_idx').on(t.broker),
    index('leads_status_idx').on(t.status),
    // The same data rules the app relies on, enforced by the database too.
    check('leads_signed_date', sql`(${t.status} = 'Signed') = (${t.signedDate} is not null)`),
    check('leads_lost_from', sql`${t.lostFrom} is null or (${t.status} = 'Lost' and ${t.lostFrom} in ('Cold', 'Outbound Sent', 'Quote Sent'))`),
    check('leads_premium', sql`${t.premium} is null or ${t.premium} >= 0`),
  ],
);

export const activities = pgTable(
  'activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    kind: activityKind('kind').notNull(),
    text: text('text').notNull(),
  },
  (t) => [index('activities_lead_idx').on(t.leadId, t.at)],
);

export const leadsRelations = relations(leads, ({ many }) => ({ activities: many(activities) }));
export const activitiesRelations = relations(activities, ({ one }) => ({ lead: one(leads, { fields: [activities.leadId], references: [leads.id] }) }));

/**
 * The last AI summary for each lead. `inputHash` is a hash of exactly what was sent to the model
 * (plus the model and prompt version), so a summary is reused until the lead or the prompt changes.
 */
export const aiSummaries = pgTable('ai_summaries', {
  leadId: text('lead_id')
    .primaryKey()
    .references(() => leads.id, { onDelete: 'cascade' }),
  inputHash: text('input_hash').notNull(),
  model: text('model').notNull(),
  output: jsonb('output').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Everyone who has signed in. Kept to the minimum: the sign-in account's ID, a display name,
 * and what they may do. No email address is stored.
 * - manager: every lead, and can import, reset, reassign and manage users.
 * - broker: only the leads assigned to `broker`.
 * - visitor: anyone who signs up to try the demo: every (fictional) lead, but no import, reset,
 *   reassign or user management, and a small AI allowance.
 */
export const userRole = pgEnum('user_role', ['manager', 'broker', 'visitor']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The Entra object ID from the token. */
    oid: text('oid').notNull(),
    displayName: text('display_name').notNull(),
    role: userRole('role').notNull().default('visitor'),
    /** The broker name on leads, for role 'broker' only. */
    broker: text('broker'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_oid_idx').on(t.oid),
    check('users_broker', sql`(${t.role} = 'broker') = (${t.broker} is not null)`),
  ],
);

/** AI requests per person per day, for each person's own limit (on top of the overall limit). */
export const aiUserUsage = pgTable(
  'ai_user_usage',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    requests: integer('requests').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** How many AI requests were made each day, across everyone, for the overall daily limit. */
export const aiUsage = pgTable('ai_usage', {
  day: date('day', { mode: 'string' }).primaryKey(),
  requests: integer('requests').notNull(),
});

/**
 * Pipeline questions already turned into a query, so asking the same question again is free.
 * Only the question and the query are kept: answers are always worked out from the current data.
 */
export const aiQuestions = pgTable('ai_questions', {
  key: text('key').primaryKey(),
  question: text('question').notNull(),
  model: text('model').notNull(),
  query: jsonb('query').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The days the demo data was put back to the sample (DEMO_DAILY_RESET). Inserting today's row
 * decides which request does the day's reset, so it happens once a day even with requests at once.
 */
export const demoResets = pgTable('demo_resets', {
  day: date('day', { mode: 'string' }).primaryKey(),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull().defaultNow(),
});
