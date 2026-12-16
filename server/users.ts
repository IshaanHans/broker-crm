/**
 * Who may do what. A valid token proves who someone is (auth.ts); this file turns that into a
 * user in our own table, with a role, and the set of leads that role may see.
 */
import { asc, eq, sql } from 'drizzle-orm';
import type { Lead } from '../shared/types';
import type { Identity } from './auth';
import type { Db } from './db/client';
import { users } from './db/schema';

export type Role = (typeof users.$inferSelect)['role'];
export interface User {
  id: string;
  displayName: string;
  role: Role;
  /** The broker name on their leads (role 'broker' only). */
  broker: string | null;
}

const columns = { id: users.id, displayName: users.displayName, role: users.role, broker: users.broker };

/**
 * The user for a signed-in identity, created on first sign-in as a visitor (or as a manager if
 * their ID is in `managers`, which is how the owner gets in). Their name is kept up to date.
 */
export async function userFor(db: Db, identity: Identity, managers: ReadonlySet<string>): Promise<User> {
  const isManager = managers.has(identity.oid);
  const name = identity.name ?? 'Visitor';
  const [row] = await db
    .insert(users)
    .values({ oid: identity.oid, displayName: name, role: isManager ? 'manager' : 'visitor' })
    .onConflictDoUpdate({
      target: users.oid,
      // Names from the token win only when the token has one; managers listed in settings stay managers.
      set: {
        displayName: identity.name ? name : sql`${users.displayName}`,
        ...(isManager ? { role: 'manager' as const, broker: null } : {}),
      },
    })
    .returning(columns);
  return row;
}

/** Which leads a user may see and change. Managers and visitors see all; a broker sees their own. */
export type Scope = { all: true } | { all: false; broker: string };

export function scopeOf(user: User): Scope {
  if (user.role === 'broker' && user.broker) return { all: false, broker: user.broker };
  if (user.role === 'broker') return { all: false, broker: '' }; // a broker not linked to a name sees nothing
  return { all: true };
}

export const inScope = (scope: Scope, lead: Pick<Lead, 'broker'>) => scope.all || lead.broker === scope.broker;

/** Everyone who has signed in, for the manager's user list. */
export async function listUsers(db: Db): Promise<(User & { createdAt: string })[]> {
  const rows = await db.select({ ...columns, createdAt: users.createdAt }).from(users).orderBy(asc(users.createdAt));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Changes someone's role (and, for a broker, which broker's leads are theirs). */
export async function setRole(db: Db, id: string, role: Role, broker: string | null): Promise<User | null> {
  const [row] = await db
    .update(users)
    .set({ role, broker: role === 'broker' ? broker : null })
    .where(eq(users.id, id))
    .returning(columns);
  return row ?? null;
}
