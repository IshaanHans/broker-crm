import { describe, expect, it } from 'vitest';
import { postgresPoolConfig } from './client';

describe('postgresPoolConfig', () => {
  const url = 'postgres://app:secret@db.example.com:5432/crm';

  it('uses TLS and checks the certificate by default', () => {
    expect(postgresPoolConfig(url)).toEqual({ connectionString: url, ssl: { rejectUnauthorized: true } });
  });

  it('turns TLS off only when asked (a local Postgres without TLS)', () => {
    expect(postgresPoolConfig(url, false).ssl).toBe(false);
  });
});
