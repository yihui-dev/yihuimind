import { createHash, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export type Actor = { id: string; scopes: string[] };
export const SCOPES = [
  'read',
  'projects:write',
  'marketing:write',
  'metrics:write',
  'sync:write',
  'local:adapter',
] as const;

export class AuthError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type TokenEntry = { id: string; sha256: string; scopes: string[]; expiresAt?: string };

export function tokenDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function isLoopbackHost(rawHost: string): boolean {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || /[\s,@/\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end === -1) return false;
    const ip = trimmed.slice(1, end);
    const rest = trimmed.slice(end + 1);
    if (rest && !/^:\d+$/.test(rest)) return false;
    return ip === '::1';
  }
  const parts = trimmed.split(':');
  if (parts.length > 2) return false;
  if (parts.length === 2 && !/^\d+$/.test(parts[1])) return false;
  const host = parts[0];
  return host === 'localhost' || host === '127.0.0.1';
}

function isServerBoundToLoopback(): boolean {
  if (process.env.YIHUIMIND_LOCAL_MODE === 'loopback') return true;
  const bindHost = (process.env.YIHUIMIND_BIND_HOST ?? process.env.HOSTNAME ?? '').trim();
  if (!bindHost) return false;
  return isLoopbackHost(bindHost);
}

function isLoopbackIp(rawIp: string): boolean {
  const normalized = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === '::ffff:127.0.0.1';
}

function hasUntrustedForwardingHeaders(request: Request): boolean {
  if (process.env.YIHUIMIND_LOCAL_MODE === 'loopback') return false;
  if (request.headers.has('forwarded') || request.headers.has('cf-connecting-ip')) return true;

  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!hops.length || hops.some((ip) => !isLoopbackIp(ip))) return true;
  }

  const xfh = request.headers.get('x-forwarded-host');
  if (xfh && !isLoopbackHost(xfh)) return true;

  const xRealIp = request.headers.get('x-real-ip');
  if (xRealIp && !isLoopbackIp(xRealIp)) return true;

  return false;
}

/**
 * Unauthenticated open mode (`YIHUIMIND_AUTH_MODE=none`) is strictly limited to
 * loopback-bound servers unless the operator explicitly sets
 * `YIHUIMIND_ALLOW_OPEN_NON_LOCAL=true` (for example inside a container whose
 * published host port is bound to 127.0.0.1).
 *
 * A forged `Host: localhost` header sent over a LAN/public interface MUST NOT
 * bypass authentication when the server is not bound to loopback.
 */
export function isLocalOpenAuthAllowed(request: Request): boolean {
  const mode = (process.env.YIHUIMIND_AUTH_MODE ?? '').trim().toLowerCase();
  if (mode !== 'none') return false;

  const hostHeader = request.headers.get('host');
  let urlHost = '';
  try {
    urlHost = new URL(request.url).hostname;
  } catch {
    return false;
  }

  if (process.env.YIHUIMIND_ALLOW_OPEN_NON_LOCAL === 'true') {
    if (hostHeader && /[\s,@/\\]/.test(hostHeader.trim())) return false;
    return true;
  }

  // Must actually be bound to a loopback interface; never rely on Host header alone.
  if (!isServerBoundToLoopback()) return false;
  if (hasUntrustedForwardingHeaders(request)) return false;

  if (hostHeader) {
    if (!isLoopbackHost(hostHeader)) return false;
  }
  return isLoopbackHost(urlHost);
}

export function authenticateToken(token: string): Actor {
  let entries: TokenEntry[];
  try {
    entries = JSON.parse(process.env.YIHUIMIND_SERVICE_TOKENS ?? '[]');
  } catch {
    throw new AuthError(503, 'AUTH_CONFIG', 'Authentication configuration is invalid');
  }
  if (!Array.isArray(entries)) {
    throw new AuthError(503, 'AUTH_CONFIG', 'Authentication configuration is invalid');
  }
  const digest = Buffer.from(tokenDigest(token), 'hex');
  for (const entry of entries) {
    if (!/^[a-f0-9]{64}$/i.test(entry.sha256 ?? '')) continue;
    if (
      timingSafeEqual(digest, Buffer.from(entry.sha256, 'hex')) &&
      (!entry.expiresAt || Date.parse(entry.expiresAt) > Date.now())
    ) {
      return {
        id: entry.id,
        scopes: entry.scopes.filter((scope) => (SCOPES as readonly string[]).includes(scope)),
      };
    }
  }
  throw new AuthError(401, 'UNAUTHENTICATED', 'A valid service token is required');
}

let cachedJwks: { url: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

export async function authenticate(
  request: Request,
  options: { machineOnly?: boolean } = {},
): Promise<Actor> {
  const bearer = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '');
  if (bearer) return authenticateToken(bearer[1]);

  if (isLocalOpenAuthAllowed(request)) {
    return {
      id: 'local-owner',
      scopes: options.machineOnly
        ? ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write']
        : [...SCOPES],
    };
  }

  if (options.machineOnly) {
    throw new AuthError(401, 'UNAUTHENTICATED', 'MCP requires an independent Bearer token');
  }

  const localSecret = process.env.YIHUIMIND_LOCAL_PROXY_SECRET;
  const localMode = process.env.YIHUIMIND_LOCAL_MODE;
  const localCapability = request.headers.get('x-ym-local-capability') ?? '';
  if (
    localMode === 'loopback' &&
    localSecret &&
    localSecret.length >= 64 &&
    localCapability.length === localSecret.length &&
    timingSafeEqual(Buffer.from(localSecret), Buffer.from(localCapability))
  ) {
    const origins = (process.env.YIHUIMIND_LOCAL_ORIGINS ?? '').split(',').filter(Boolean);
    const host = request.headers.get('host') ?? '';
    const origin = request.headers.get('origin');
    if (
      !origins.some((o) => new URL(o).host === host) ||
      (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
        (!origin || !origins.includes(origin)))
    ) {
      throw new AuthError(403, 'LOCAL_ORIGIN_REJECTED', 'Local Host or Origin is not allowed');
    }
    return { id: 'local-controlled-adapter', scopes: [...SCOPES] };
  }

  const assertion = request.headers.get('cf-access-jwt-assertion');
  const issuer = process.env.YIHUIMIND_ACCESS_ISSUER?.replace(/\/$/, '');
  const audience = process.env.YIHUIMIND_ACCESS_AUDIENCE;
  if (assertion && issuer && audience) {
    if (!issuer.startsWith('https://')) {
      throw new AuthError(503, 'AUTH_CONFIG', 'Access issuer must use HTTPS');
    }
    const url = `${issuer}/cdn-cgi/access/certs`;
    if (cachedJwks?.url !== url) {
      cachedJwks = { url, keys: createRemoteJWKSet(new URL(url)) };
    }
    try {
      return await verifyAccessAssertion(assertion, cachedJwks.keys, issuer, audience);
    } catch {
      throw new AuthError(401, 'UNAUTHENTICATED', 'Access identity could not be verified');
    }
  }
  throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication is required');
}

export async function verifyAccessAssertion(
  assertion: string,
  keys: Parameters<typeof jwtVerify>[1],
  issuer: string,
  audience: string,
): Promise<Actor> {
  const { payload } = await jwtVerify(assertion, keys, { issuer, audience, algorithms: ['RS256'] });
  const permitted = (process.env.YIHUIMIND_ACCESS_SUBJECTS ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const emails = (process.env.YIHUIMIND_ACCESS_EMAILS ?? '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (!payload.sub || !(permitted.includes(payload.sub) || (email && emails.includes(email)))) {
    throw new Error('Identity is not authorized');
  }
  return {
    id: `access:${payload.sub}`,
    scopes: (process.env.YIHUIMIND_ACCESS_SCOPES ?? 'read')
      .split(',')
      .filter((s) => (SCOPES as readonly string[]).includes(s)),
  };
}

export function checkBrowserOrigin(request: Request) {
  if (request.headers.has('authorization') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return;
  }
  const origin = request.headers.get('origin');
  const allowed = [
    process.env.YIHUIMIND_ALLOWED_ORIGINS,
    process.env.YIHUIMIND_LOCAL_MODE === 'loopback' ? process.env.YIHUIMIND_LOCAL_ORIGINS : '',
  ]
    .filter(Boolean)
    .join(',')
    .split(',')
    .filter(Boolean);

  if (isLocalOpenAuthAllowed(request) && origin) {
    try {
      if (isLoopbackHost(new URL(origin).hostname)) return;
    } catch {
      // fall through
    }
  }

  if (!origin || !(allowed.length ? allowed : [new URL(request.url).origin]).includes(origin)) {
    throw new AuthError(403, 'ORIGIN_REJECTED', 'This browser origin is not allowed');
  }
}
