/**
 * Reading and writing leads. The rules for what a change does live in shared/leadOps.ts;
 * this file only loads leads, saves the result and records the activity, in one transaction.
 */
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { ChangeResult } from '../shared/leadOps';
import type { Activity, Lead } from '../shared/types';
import type { Db } from './db/client';
import { activities, leads } from './db/schema';
import { inScope, type Scope } from './users';


type LeadRow = typeof leads.$inferSelect;
type ActivityRow = typeof activities.$inferSelect;

/** A database row as the app's Lead. The lost fields only appear on lost leads, as in the browser. */
function toLead(row: LeadRow, acts: ActivityRow[] = []): Lead {
  const { lostFrom, lostReason, updatedAt: _updatedAt, ...rest } = row;
  return {
    ...rest,
    ...(row.status === 'Lost' ? { lostFrom: lostFrom as Lead['lostFrom'], lostReason } : {}),
    activity: acts.map((a): Activity => ({ id: a.id, date: a.at.toISOString(), kind: a.kind, text: a.text })),
  };
}

function toRow(lead: Lead): typeof leads.$inferInsert {
  return {
    id: lead.id,
    clientName: lead.clientName,
    entityType: lead.entityType,
    contactName: lead.contactName,
    contactEmail: lead.contactEmail,
    contactPhone: lead.contactPhone,
    address: lead.address,
    city: lead.city,
    state: lead.state,
    industry: lead.industry,
    annualRevenue: lead.annualRevenue,
    employees: lead.employees,
    broker: lead.broker,
    status: lead.status,
    createdDate: lead.createdDate,
    statusChangedDate: lead.statusChangedDate,
    signedDate: lead.signedDate,
    insuranceType: lead.insuranceType,
    premium: lead.premium,
    lostFrom: lead.status === 'Lost' ? lead.lostFrom ?? null : null,
    lostReason: lead.status === 'Lost' ? lead.lostReason ?? null : null,
  };
}

const withActivity = { activities: { orderBy: [desc(activities.at)] } };

/** Every lead the scope allows, oldest ID first, each with its activity newest first. */
export async function listLeads(db: Db, scope: Scope): Promise<Lead[]> {
  const rows = await db.query.leads.findMany({
    where: scope.all ? undefined : eq(leads.broker, scope.broker),
    orderBy: [asc(leads.id)],
    with: withActivity,
  });
  return rows.map(({ activities: acts, ...row }) => toLead(row, acts));
}

/** One lead, or null if it doesn't exist or is outside the scope (the two look the same on purpose). */
export async function getLead(db: Db, id: string, scope: Scope): Promise<Lead | null> {
  const row = await db.query.leads.findFirst({ where: eq(leads.id, id), with: withActivity });
  if (!row || !inScope(scope, row)) return null;
  const { activities: acts, ...rest } = row;
  return toLead(rest, acts);
}

export class NotFoundError extends Error {}
export class RuleError extends Error {}

/**
 * Applies a shared rule to one lead. The row is locked for the transaction, so two people
 * moving the same lead at once can't both work from the old state. A lead outside the scope
 * is "not found", checked on the locked row so a reassignment can't slip in between.
 */
export async function changeLead(db: Db, id: string, rule: (lead: Lead) => ChangeResult, scope: Scope): Promise<Lead> {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(leads).where(eq(leads.id, id)).for('update');
    if (!row || !inScope(scope, row)) throw new NotFoundError(`Lead ${id} not found.`);
    const result = rule(toLead(row));
    if (!result.ok) throw new RuleError(result.error);
    if (!result.change) return;
    const { lead, activity } = result.change;
    const { id: _id, ...fields } = toRow(lead);
    await tx.update(leads).set({ ...fields, updatedAt: sql`now()` }).where(eq(leads.id, id));
    await tx.insert(activities).values({ leadId: id, kind: activity.kind, text: activity.text });
  });
  return (await getLead(db, id, { all: true }))!; // already checked above
}

export async function addNote(db: Db, id: string, text: string, scope: Scope): Promise<Lead> {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ broker: leads.broker }).from(leads).where(eq(leads.id, id)).for('share');
    if (!row || !inScope(scope, row)) throw new NotFoundError(`Lead ${id} not found.`);
    await tx.insert(activities).values({ leadId: id, kind: 'note', text });
  });
  return (await getLead(db, id, { all: true }))!; // already checked above
}

/** Inserts a new lead with its "Lead created" activity. */
export async function insertLead(db: Db, lead: Lead): Promise<Lead> {
  await db.transaction(async (tx) => {
    await tx.insert(leads).values(toRow(lead));
    await tx.insert(activities).values({ leadId: lead.id, kind: 'created', text: 'Lead created' });
  });
  return (await getLead(db, lead.id, { all: true }))!;
}

/** Replaces every lead (an import or a reset). Their activity goes with them. */
export async function replaceLeads(db: Db, next: Lead[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(leads);
    // Insert in batches to stay well under Postgres's limit on parameters per statement.
    for (let i = 0; i < next.length; i += 500) await tx.insert(leads).values(next.slice(i, i + 500).map(toRow));
  });
}

export async function leadIds(db: Db): Promise<string[]> {
  return (await db.select({ id: leads.id }).from(leads)).map((r) => r.id);
}

export async function countLeads(db: Db): Promise<number> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(leads);
  return n;
}
