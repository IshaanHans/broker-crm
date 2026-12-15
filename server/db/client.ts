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
 * Settings for the node-postgres pool. TLS is on, with the server's certificate and host name checked
 * against Node's trusted CAs (Azure's and Neon's are among them). `ssl: false` is for a local Postgres
 * without TLS.
 *
 * `sslmode` and `ssl` are removed from the URL so this setting alone decides. Providers' URLs often say
 * `sslmode=require`, and node-postgres applies URL options over these settings. Today it treats
 * `require` as full verification, but its next major version will check less, so a provider's URL
 * could quietly weaken the check. Other options in the URL, such as `sslrootcert`, still apply.
 */
export function postgresPoolConfig(url: string, ssl = true): pg.PoolConfig {
  return { connectionString: withoutSslMode(url), ssl: ssl ? { rejectUnauthorized: true } : false };
}

function withoutSslMode(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url; // Not a URL node-postgres would parse as one either; leave it unchanged.
  }
  parsed.searchParams.delete('sslmode');
  parsed.searchParams.delete('ssl');
  return parsed.toString();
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
