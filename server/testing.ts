/**
 * Test helpers (used only by *.test.ts): users with each role, and real signed tokens from a
 * local test key, so the tests exercise the same token checks as production.
 */
import { randomUUID } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { tokenVerifier, type TokenRules } from './auth';
import type { Db } from './db/client';
import { setRole, userFor, type Role, type User } from './users';

export const TEST_TENANT = '11111111-2222-3333-4444-555555555555';
export const TEST_RULES: TokenRules = {
  issuer: `https://${TEST_TENANT}.ciamlogin.com/${TEST_TENANT}/v2.0`,
  audience: '99999999-8888-7777-6666-555555555555',
  scope: 'access_as_user',
};

/** A signing key and the matching key set, like a tenant's published keys. */
export async function testKeys() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const keys = createLocalJWKSet({ keys: [jwk] });

  /** A token as Entra would issue it; `claims` and `options` override the defaults to make bad ones. */
  async function token(claims: Record<string, unknown> = {}, options: { expiresIn?: string | number; key?: CryptoKey } = {}) {
    // Issuer and audience go in the claims, so a test can override them with wrong ones.
    return new SignJWT({ iss: TEST_RULES.issuer, aud: TEST_RULES.audience, oid: randomUUID(), name: 'Test Person', scp: TEST_RULES.scope, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? '1h')
      .sign(options.key ?? privateKey);
  }

  return { keys, token, verify: tokenVerifier(TEST_RULES, keys) };
}

/** A signed-up user with the given role (brokers are linked to `broker`). */
export async function makeUser(db: Db, role: Role, broker?: string, name = `Test ${role}`): Promise<User> {
  const user = await userFor(db, { oid: randomUUID(), name }, new Set());
  if (role === 'visitor') return user;
  return (await setRole(db, user.id, role, broker ?? null))!;
}
