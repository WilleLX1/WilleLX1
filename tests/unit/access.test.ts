import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { verifyAccess } from '../../workers/admin/src/access';
import { createAdmin, type AdminEnv } from '../../workers/admin/src/app';

const config = {
  ACCESS_ISSUER: 'https://test-portfolio.cloudflareaccess.com',
  ACCESS_AUDIENCE: 'portfolio-admin-aud',
  ADMIN_EMAIL: 'owner@example.test',
  ADMIN_ORIGIN: 'https://admin.example.test',
};
const keys = await generateKeyPair('RS256', { extractable: true });
const signatureKeys = createLocalJWKSet({ keys: [await exportJWK(keys.publicKey)] });

function request(token: string, origin = config.ADMIN_ORIGIN) {
  return new Request(`${origin}/api/v1/overview`, { headers: { 'Cf-Access-Jwt-Assertion': token } });
}

function jwt(email = config.ADMIN_EMAIL, issuer = config.ACCESS_ISSUER, audience = config.ACCESS_AUDIENCE, expires = '2m') {
  return new SignJWT({ email }).setProtectedHeader({ alg: 'RS256' }).setSubject('portfolio-admin')
    .setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime(expires).sign(keys.privateKey);
}

describe('admin access', () => {
  let valid: string;
  beforeAll(async () => { valid = await jwt(); });

  it('accepts a signed assertion for the administrator and configured origin', async () => {
    expect(await verifyAccess(request(valid), config, signatureKeys)).toBe(true);
  });

  it('rejects invalid signatures, claims, and alternate origins', async () => {
    const other = await generateKeyPair('RS256');
    const invalid = await new SignJWT({ email: config.ADMIN_EMAIL }).setProtectedHeader({ alg: 'RS256' })
      .setIssuer(config.ACCESS_ISSUER).setAudience(config.ACCESS_AUDIENCE)
      .setIssuedAt().setSubject('portfolio-admin').setExpirationTime('5m').sign(other.privateKey);
    for (const token of [invalid, await jwt('outsider@example.test'), await jwt(config.ADMIN_EMAIL, 'another-issuer'),
      await jwt(config.ADMIN_EMAIL, config.ACCESS_ISSUER, 'wrong-audience'), await jwt(config.ADMIN_EMAIL, config.ACCESS_ISSUER, config.ACCESS_AUDIENCE, '1m ago')]) {
      expect(await verifyAccess(request(token), config, signatureKeys)).toBe(false);
    }
    expect(await verifyAccess(request(valid, 'https://preview.example.test'), config, signatureKeys)).toBe(false);
  });

  it('protects all assets and API routes before invoking any bindings', async () => {
    const assets = vi.fn();
    const app = createAdmin();
    const env = { ...config, ASSETS: { fetch: assets } } as unknown as AdminEnv;
    for (const path of ['/', '/assets/index.js', '/api/v1/overview', '/api/v1/settings', '/api/v1/data']) {
      const response = await app.request(config.ADMIN_ORIGIN + path, { headers: { 'Cf-Access-Authenticated-User-Email': config.ADMIN_EMAIL } }, env);
      expect(response.status).toBe(403);
      expect(response.headers.get('Cache-Control')).toContain('no-store');
    }
    expect(assets).not.toHaveBeenCalled();
  });
});
