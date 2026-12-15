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

  it("ignores sslmode and ssl in the URL, so a provider's URL can't weaken or override the check", () => {
    const provider = `${url}?sslmode=require&channel_binding=require`;
    const config = postgresPoolConfig(provider);
    expect(config.connectionString).toBe(`${url}?channel_binding=require`);
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(postgresPoolConfig(`${url}?ssl=no-verify`).connectionString).toBe(url);
    expect(postgresPoolConfig(`${url}?sslmode=disable`).ssl).toEqual({ rejectUnauthorized: true });
  });

  it('keeps the rest of the URL as it is, including an encoded password', () => {
    const encoded = 'postgres://app:p%40ss%2Fw0rd@db.example.com/crm?sslmode=require&options=-c%20search_path%3Dapp';
    expect(postgresPoolConfig(encoded).connectionString).toBe('postgres://app:p%40ss%2Fw0rd@db.example.com/crm?options=-c+search_path%3Dapp');
  });
});
