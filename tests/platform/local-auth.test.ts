import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import {
  createLoopbackProxy,
  localRequestAllowed,
} from '../../scripts/platform/loopback-proxy.mjs';
import { authenticate, verifyAccessAssertion } from '../../src/lib/platform/auth';

const listen = (server: http.Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve((server.address() as import('node:net').AddressInfo).port),
    ),
  );

const close = (server: http.Server) =>
  new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );

const send = (port: number, headers: Record<string, string>, method = 'GET') =>
  new Promise<{ status: number; body: string }>((resolve) => {
    const request = http.request(
      { hostname: '127.0.0.1', port, path: '/api/test', method, headers },
      (response) => {
        let body = '';
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode!, body }));
      },
    );
    request.end();
  });

test('local trust checks the real peer plus pinned Host and browser Origin; a forged Host is insufficient', () => {
  const safe = { remoteAddress: '127.0.0.1', host: 'localhost:4400', method: 'GET', port: 4400 };
  assert.ok(localRequestAllowed(safe));
  assert.equal(localRequestAllowed({ ...safe, remoteAddress: '203.0.113.1' }), false);
  assert.equal(localRequestAllowed({ ...safe, host: 'evil.example:4400' }), false);
  assert.equal(localRequestAllowed({ ...safe, method: 'POST' }), false);
  assert.equal(
    localRequestAllowed({ ...safe, method: 'POST', origin: 'https://evil.example' }),
    false,
  );
  assert.equal(localRequestAllowed({ ...safe, fetchSite: 'cross-site' }), false);
  assert.ok(localRequestAllowed({ ...safe, method: 'POST', origin: 'http://localhost:4400' }));
});

test('loopback launcher binds privately, strips forged forwarding/capability headers and injects a process-only secret', async () => {
  const secret = randomBytes(48).toString('hex');
  const upstream = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(request.headers));
  });
  const upstreamPort = await listen(upstream);
  const proxy = createLoopbackProxy({ port: '0', upstreamPort, secret });
  const port = await listen(proxy);
  // port is mutable only in this fixture: construct another proxy with its real pinned public port.
  await close(proxy);
  const final = createLoopbackProxy({ port, upstreamPort, secret });
  await new Promise<void>((resolve) => final.listen(port, '127.0.0.1', resolve));
  try {
    assert.equal((final.address() as import('node:net').AddressInfo).address, '127.0.0.1');
    const result = await send(port, {
      host: `localhost:${port}`,
      'x-ym-local-capability': 'forged',
      'x-forwarded-host': 'evil.example',
    });
    assert.equal(result.status, 200);
    const received = JSON.parse(result.body);
    assert.equal(received['x-ym-local-capability'], secret);
    assert.equal(received['x-forwarded-host'], `localhost:${port}`);
    assert.equal(
      (await send(port, { host: `localhost:${port}`, origin: 'https://evil.example' }, 'POST'))
        .status,
      403,
    );
    assert.equal((await send(port, { host: 'evil.example' })).status, 403);
  } finally {
    await close(final);
    await close(upstream);
  }
});

test('application local mode requires launcher capability; websites and MCP keep separate identities', async () => {
  const previous = { ...process.env };
  const secret = randomBytes(48).toString('hex');
  Object.assign(process.env, {
    YIHUIMIND_LOCAL_MODE: 'loopback',
    YIHUIMIND_LOCAL_PROXY_SECRET: secret,
    YIHUIMIND_LOCAL_ORIGINS: 'http://localhost:4400,http://127.0.0.1:4400',
  });
  delete process.env.YIHUIMIND_AUTH_MODE;
  try {
    const allowed = new Request('http://localhost:4400/api/test', {
      method: 'POST',
      headers: {
        host: 'localhost:4400',
        origin: 'http://localhost:4400',
        'x-ym-local-capability': secret,
      },
    });
    assert.equal((await authenticate(allowed)).id, 'local-controlled-adapter');
    await assert.rejects(authenticate(allowed, { machineOnly: true }), { status: 401 });
    await assert.rejects(
      authenticate(
        new Request('http://localhost:4400/api/test', { headers: { host: 'localhost:4400' } }),
      ),
      { status: 401 },
    );
    await assert.rejects(
      authenticate(
        new Request('http://localhost:4400/api/test', {
          method: 'POST',
          headers: {
            host: 'localhost:4400',
            origin: 'https://evil.example',
            'x-ym-local-capability': secret,
          },
        }),
      ),
      { status: 403 },
    );
    process.env.YIHUIMIND_LOCAL_MODE = 'disabled';
    await assert.rejects(authenticate(allowed), { status: 401 });
  } finally {
    process.env = previous;
  }
});

test('Access verifies signature, issuer and audience before exact subject/email allowlists; empty lists refuse access', async () => {
  const previous = { ...process.env };
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const issuer = 'https://access.example';
  const audience = 'mind-audience';
  const assertion = await new SignJWT({ email: 'owner@example.com' })
    .setProtectedHeader({ alg: 'RS256' })
    .setSubject('verified-owner')
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
  try {
    process.env.YIHUIMIND_ACCESS_SUBJECTS = '';
    process.env.YIHUIMIND_ACCESS_EMAILS = 'owner@example.com';
    process.env.YIHUIMIND_ACCESS_SCOPES = 'read,marketing:write';
    assert.equal(
      (await verifyAccessAssertion(assertion, async () => publicKey, issuer, audience)).id,
      'access:verified-owner',
    );
    await assert.rejects(
      verifyAccessAssertion(assertion, async () => publicKey, issuer, 'wrong-audience'),
    );
    const wrong = await generateKeyPair('RS256');
    await assert.rejects(
      verifyAccessAssertion(assertion, async () => wrong.publicKey, issuer, audience),
    );
    process.env.YIHUIMIND_ACCESS_EMAILS = '';
    await assert.rejects(verifyAccessAssertion(assertion, async () => publicKey, issuer, audience));
    process.env.YIHUIMIND_ACCESS_SUBJECTS = 'verified-owner';
    assert.ok(
      (
        await verifyAccessAssertion(assertion, async () => publicKey, issuer, audience)
      ).scopes.includes('marketing:write'),
    );
  } finally {
    process.env = previous;
  }
});

test('YIHUIMIND_AUTH_MODE=none rejects forged Host headers when server is not bound to loopback', async () => {
  const previous = { ...process.env };
  try {
    process.env.YIHUIMIND_AUTH_MODE = 'none';
    delete process.env.YIHUIMIND_ALLOW_OPEN_NON_LOCAL;
    delete process.env.YIHUIMIND_LOCAL_MODE;
    delete process.env.YIHUIMIND_BIND_HOST;

    // 1. Server listening on 0.0.0.0 (all interfaces): forged Host: localhost:4400 MUST be rejected
    process.env.HOSTNAME = '0.0.0.0';
    const spoofedFromLan = new Request('http://localhost:4400/api/mainline-board', {
      headers: { host: 'localhost:4400' },
    });
    await assert.rejects(authenticate(spoofedFromLan), { status: 401 });

    // 2. Unset bind host: also fail-closed against forged Host headers
    delete process.env.HOSTNAME;
    await assert.rejects(authenticate(spoofedFromLan), { status: 401 });

    // 3. Server bound strictly to 127.0.0.1: genuine loopback passes, spoofed Host / forwarding headers fail
    process.env.YIHUIMIND_BIND_HOST = '127.0.0.1';
    assert.equal((await authenticate(spoofedFromLan)).id, 'local-owner');
    assert.equal((await authenticate(spoofedFromLan, { machineOnly: true })).id, 'local-owner');

    const badHost = new Request('http://localhost:4400/api/mainline-board', {
      headers: { host: 'evil.example:4400' },
    });
    await assert.rejects(authenticate(badHost), { status: 401 });

    const multiHost = new Request('http://localhost:4400/api/mainline-board', {
      headers: { host: 'localhost:4400, evil.example' },
    });
    await assert.rejects(authenticate(multiHost), { status: 401 });

    const nextLoopbackHeaders = new Request('http://127.0.0.1:4400/api/mainline-board', {
      headers: {
        host: '127.0.0.1:4400',
        'x-forwarded-for': '::ffff:127.0.0.1',
        'x-forwarded-host': '127.0.0.1:4400',
      },
    });
    assert.equal((await authenticate(nextLoopbackHeaders)).id, 'local-owner');

    const proxied = new Request('http://localhost:4400/api/mainline-board', {
      headers: { host: 'localhost:4400', 'x-forwarded-for': '192.168.1.50, 127.0.0.1' },
    });
    await assert.rejects(authenticate(proxied), { status: 401 });

    const spoofedForwardedHost = new Request('http://localhost:4400/api/mainline-board', {
      headers: { host: 'localhost:4400', 'x-forwarded-host': 'evil.example' },
    });
    await assert.rejects(authenticate(spoofedForwardedHost), { status: 401 });

    const remoteUrl = new Request('https://yihuimind.example.com/api/test', {
      headers: { host: 'yihuimind.example.com' },
    });
    await assert.rejects(authenticate(remoteUrl), { status: 401 });

    // 4. Explicit opt-in (e.g. Docker container with 127.0.0.1 host port mapping) works when intentional
    process.env.YIHUIMIND_BIND_HOST = '0.0.0.0';
    process.env.YIHUIMIND_ALLOW_OPEN_NON_LOCAL = 'true';
    assert.equal((await authenticate(spoofedFromLan)).id, 'local-owner');
  } finally {
    process.env = previous;
  }
});
