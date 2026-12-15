/**
 * Opens the database and brings its tables up to date.
 *
 * - DATABASE_URL set: a real Postgres server (Azure Database for PostgreSQL in production).
 *   The connection uses TLS with certificate checks unless `ssl` is false (see postgresPoolConfig).
 * - Otherwise: PGlite, Postgres compiled to WebAssembly, running inside this Node process.
 *   It keeps its files in `dataDir`, or in memory when there is none (tests). No install needed.
 *
 * Both run the same migrations and the same queries, so local runs and tests exercise real Postgres SQL.
 */
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  close: () => Promise<void>;
}

const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

/**
 * Settings for the node-postgres pool. TLS is on, with the server's certificate checked against
 * Node's trusted CAs (Azure's are among them). `ssl: false` is for a local Postgres without TLS.
 * An `sslmode` in the URL itself takes precedence over this (node-postgres reads it last).
 */
export function postgresPoolConfig(url: string, ssl = true): pg.PoolConfig {
  return { connectionString: url, ssl: ssl ? { rejectUnauthorized: true } : false };
}

export async function openDatabase(options: { url?: string; ssl?: boolean; dataDir?: string } = {}): Promise<Database> {
  if (options.url) {
    const pool = new pg.Pool(postgresPoolConfig(options.url, options.ssl));
    const db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    return { db, close: () => pool.end() };
  }
  const client = new PGlite(options.dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  return { db, close: () => client.close() };
}
