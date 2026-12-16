/**
 * Sign-in: checking the access token the browser sends with every request.
 *
 * The app signs people in with Microsoft Entra External ID. The browser gets an access token for
 * this API and sends it as `Authorization: Bearer <token>`. Here the token's signature is checked
 * against the tenant's published keys, and its issuer, audience, expiry and scope must all match.
 * Who the person is comes only from a token that passes; what they may do comes from our own
 * `users` table (see users.ts), never from the browser.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** The signed-in person, as proven by a valid token. */
export interface Identity {
  /** The user's object ID in the tenant: stable, and never reused. */
  oid: string;
  /** Their display name from the token, if it has one. */
  name: string | null;
}

export type VerifyToken = (token: string) => Promise<Identity>;

export interface TokenRules {
  issuer: string;
  /** The API's client ID: tokens for any other app are refused. */
  audience: string;
  /** The delegated scope the web app asks for. */
  scope: string;
}

/** The token rules and key address for an External ID tenant (ciamlogin.com). */
export function entraExternalId(tenantId: string, apiClientId: string): { rules: TokenRules; jwksUrl: URL } {
  const base = `https://${tenantId}.ciamlogin.com/${tenantId}`;
  return {
    rules: { issuer: `${base}/v2.0`, audience: apiClientId, scope: 'access_as_user' },
    jwksUrl: new URL(`${base}/discovery/v2.0/keys`),
  };
}

export class AuthError extends Error {}

/**
 * Makes a token checker. `keys` is the tenant's key set: fetched from Microsoft (and cached) in
 * production, or a local test key in the tests, so the tests run exactly this code.
 */
export function tokenVerifier(rules: TokenRules, keys: JWTVerifyGetKey): VerifyToken {
  return async (token) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        issuer: rules.issuer,
        audience: rules.audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'oid'],
        clockTolerance: 60,
      }));
    } catch (e) {
      throw new AuthError(`Token refused: ${e instanceof Error ? e.message : String(e)}`);
    }
    const scopes = typeof payload.scp === 'string' ? payload.scp.split(' ') : [];
    if (!scopes.includes(rules.scope)) throw new AuthError(`Token refused: missing the ${rules.scope} scope.`);
    const oid = payload.oid;
    if (typeof oid !== 'string' || !/^[0-9a-f-]{36}$/i.test(oid)) throw new AuthError('Token refused: no valid user ID.');
    const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 100) : null;
    return { oid: oid.toLowerCase(), name };
  };
}

/** The production checker: Microsoft's keys, fetched when needed and cached by jose. */
export function entraVerifier(tenantId: string, apiClientId: string): VerifyToken {
  const { rules, jwksUrl } = entraExternalId(tenantId, apiClientId);
  return tokenVerifier(rules, createRemoteJWKSet(jwksUrl, { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 }));
}

/** The token from an `Authorization: Bearer …` header, or null. */
export function bearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer ([A-Za-z0-9._~+/=-]+)$/);
  return match ? match[1] : null;
}
