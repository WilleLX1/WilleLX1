import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AccessConfig {
  ACCESS_ISSUER?: string;
  ACCESS_AUDIENCE?: string;
  ADMIN_EMAIL?: string;
  ADMIN_ORIGIN?: string;
}

const issuers = new Map<string, JWTVerifyGetKey>();

export async function verifyAccess(request: Request, config: AccessConfig, keys?: JWTVerifyGetKey) {
  const { ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, ADMIN_EMAIL: email, ADMIN_ORIGIN: origin } = config;
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience || !email || !origin
    || !origin.startsWith('https://') || new URL(request.url).origin !== origin) return false;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 8192) return false;
  try {
    let keyset = keys ?? issuers.get(issuer);
    if (!keyset) {
      keyset = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 4000 });
      issuers.set(issuer, keyset);
    }
    const { payload } = await jwtVerify(token, keyset, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'sub', 'email'],
    });
    return typeof payload.email === 'string' && payload.email.toLowerCase() === email.toLowerCase();
  } catch {
    return false;
  }
}
