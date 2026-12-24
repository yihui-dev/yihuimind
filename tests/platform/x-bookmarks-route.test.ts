import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const extension = `chrome-extension://${'a'.repeat(32)}`;
const url = 'http://127.0.0.1:4400/api/x-bookmarks';
const originalCwd = process.cwd();
const originalEnv = { ...process.env };
let directory: string;
let route: typeof import('../../src/app/api/x-bookmarks/route');

const batch = {
  account: 'alex_builds',
  runId: 'route-test',
  mode: 'full',
  status: 'complete',
  cursor: null,
  items: [{ id: '123', url: 'https://x.com/test/status/123', author: 'Test', text: 'hello' }],
};

function post(headers: Record<string, string> = {}, body: unknown = batch) {
  return route.POST(
    new Request(url, {
      method: 'POST',
      headers: {
        host: '127.0.0.1:4400',
        origin: extension,
        'content-type': 'application/json',
        'x-ym-bookmarks': '1',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

before(async () => {
  // The archive path is resolved from cwd at import time; never touch the real workspace.
  directory = await mkdtemp(path.join(os.tmpdir(), 'ym-bookmarks-route-'));
  process.chdir(directory);
  delete process.env.YIHUIMIND_LOCAL_MODE;
  delete process.env.YIHUIMIND_ALLOW_OPEN_NON_LOCAL;
  process.env.YIHUIMIND_AUTH_MODE = 'none';
  process.env.YIHUIMIND_BIND_HOST = '127.0.0.1';
  route = await import('../../src/app/api/x-bookmarks/route');
});

after(async () => {
  process.chdir(originalCwd);
  process.env = originalEnv;
  await rm(directory, { recursive: true, force: true });
});

test('the extension can save and read back through the local API', async () => {
  const preflight = route.OPTIONS(
    new Request(url, { method: 'OPTIONS', headers: { host: '127.0.0.1:4400', origin: extension } }),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), extension);

  const saved = await post();
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).total, 1);
  assert.ok((await stat(path.join(directory, '.yihuimind-data/x-bookmarks.json'))).isFile());

  const list = await route.GET(new Request(url, { headers: { host: '127.0.0.1:4400' } }));
  assert.equal((await list.json()).items[0].id, '123');
});

test('other websites, remote hosts and unmarked requests cannot write', async () => {
  assert.equal((await post({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ origin: 'http://localhost:3000' })).status, 403);
  assert.equal((await post({ host: 'mind.example.com' })).status, 403);
  assert.equal((await post({ 'x-ym-bookmarks': '' })).status, 403);
});

test('an unbound account gets an actionable error', async () => {
  const response = await post({}, { ...batch, account: 'someone_else' });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /xBookmarks\.accounts/);
});

test('authentication and the module switch both apply', async () => {
  process.env.YIHUIMIND_AUTH_MODE = 'token';
  assert.equal((await post()).status, 401);
  process.env.YIHUIMIND_AUTH_MODE = 'none';
  process.env.YIHUIMIND_MODULE_X_BOOKMARKS = 'false';
  assert.equal((await post()).status, 404);
  delete process.env.YIHUIMIND_MODULE_X_BOOKMARKS;
});

test('the global origin gate lets the extension reach only the bookmarks route', async () => {
  const { proxy } = await import('../../src/proxy');
  const { NextRequest } = await import('next/server');
  const send = (pathname: string) =>
    proxy(
      new NextRequest(`http://127.0.0.1:4400${pathname}`, {
        method: 'POST',
        headers: { host: '127.0.0.1:4400', origin: extension },
      }),
    );
  assert.equal((await send('/api/x-bookmarks')).status, 200);
  assert.equal((await send('/api/timeline')).status, 403);
});
