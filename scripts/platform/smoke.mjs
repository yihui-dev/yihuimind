import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import pg from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createLoopbackProxy } from './loopback-proxy.mjs';
import { migrate } from './migrate.mjs';

const base = new URL(
  process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgresql://${os.userInfo().username}@127.0.0.1:5432/postgres`,
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw new Error('Smoke test refuses non-loopback PostgreSQL');
}
const dbName = `yihuimind_smoke_${randomBytes(8).toString('hex')}`;
const dbUrl = new URL(base);
dbUrl.pathname = `/${dbName}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';

const admin = new pg.Client({ connectionString: adminUrl.href });
await admin.connect();

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });

const port = await freePort();
const upstream = await freePort();
const secret = randomBytes(48).toString('hex');
const token = randomBytes(32).toString('hex');

const env = {
  ...process.env,
  PATH: `${process.cwd()}/node_modules/.bin:${process.env.PATH}`,
  DATABASE_URL: dbUrl.href,
  YIHUIMIND_AUTH_MODE: 'token',
  YIHUIMIND_BIND_HOST: '127.0.0.1',
  YIHUIMIND_LOCAL_MODE: 'loopback',
  YIHUIMIND_LOCAL_PROXY_SECRET: secret,
  YIHUIMIND_LOCAL_ORIGINS: `http://localhost:${port},http://127.0.0.1:${port}`,
  YIHUIMIND_LOCAL_CAPABILITIES: 'true',
  YIHUIMIND_SERVICE_TOKENS: JSON.stringify([
    {
      id: 'smoke-machine',
      sha256: createHash('sha256').update(token).digest('hex'),
      scopes: ['read', 'projects:write', 'marketing:write'],
    },
  ]),
};

let server;
let client;
const proxy = createLoopbackProxy({ port, upstreamPort: upstream, secret });

const capture = (child) =>
  new Promise((resolve) => {
    let logs = '';
    child.stdout?.on('data', (chunk) => (logs += chunk));
    child.stderr?.on('data', (chunk) => (logs += chunk));
    child.on('exit', (code) => resolve({ code, logs }));
  });

try {
  await admin.query(`CREATE DATABASE ${dbName}`);
  await migrate(dbUrl.href);
  const seeded = await capture(
    spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/platform/seed.ts'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  if (seeded.code !== 0) throw new Error(`Smoke seed failed: ${seeded.logs}`);

  await new Promise((resolve) => proxy.listen(port, '127.0.0.1', resolve));
  server = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...env, HOSTNAME: '127.0.0.1', PORT: String(upstream) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  server.stderr?.on('data', (chunk) => (logs += chunk));
  server.stdout?.on('data', () => {});

  const baseUrl = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${baseUrl}/api/health`)).status === 200) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) throw new Error(`Local runtime did not become healthy: ${logs}`);

  const routes = [
    '/',
    '/board',
    '/inbox',
    '/marketing',
    '/dashboard',
    '/timeline',
    '/docs',
    '/docs/yihuimind',
    '/skills',
    '/trash',
  ];
  for (const route of routes) {
    const response = await fetch(baseUrl + route);
    if (response.status !== 200) throw new Error(`${route} returned ${response.status}\n${logs}`);
    await response.text();
  }

  const state = await fetch(`${baseUrl}/api/project-directory-state`).then((r) => r.json());
  const id = Object.keys(state.versions)[0];
  const original = state.state.archivedIds.includes(id);
  for (const value of [!original, original]) {
    const current = await fetch(`${baseUrl}/api/project-directory-state`).then((r) => r.json());
    const response = await fetch(`${baseUrl}/api/project-directory-state`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: id,
        kind: 'archived',
        value,
        expectedVersion: current.versions[id],
        idempotencyKey: randomBytes(16).toString('hex'),
      }),
    });
    if (response.status !== 200) throw new Error(`Local mutation returned ${response.status}`);
  }

  const noOrigin = await fetch(`${baseUrl}/api/project-directory-state`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (noOrigin.status !== 403) throw new Error('Local CSRF guard failed');

  const mcp = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (mcp.status !== 401) throw new Error('Local website identity leaked into MCP');

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/platform/mcp-stdio.mjs'],
    env: {
      PATH: process.env.PATH ?? '',
      YIHUIMIND_API_URL: baseUrl,
      YIHUIMIND_SERVICE_TOKEN: token,
    },
    stderr: 'pipe',
  });
  client = new Client({ name: 'yihuimind-smoke', version: '1' });
  await client.connect(transport);
  const tools = await client.listTools();
  if (!tools.tools.some((t) => t.name === 'list_mainline_tasks')) {
    throw new Error('Bundled stdio tools unavailable');
  }
  const created = await client.callTool({
    name: 'create_marketing_post',
    arguments: {
      projectId: 'acme-studio',
      title: 'Synthetic smoke test post',
      expectedVersion: 0,
      idempotencyKey: randomBytes(16).toString('hex'),
    },
  });
  if (created.isError) throw new Error('Bundled stdio write failed');
  const post = created.structuredContent;
  const read = await client.callTool({ name: 'get_marketing_post', arguments: { id: post.id } });
  if (read.isError || read.structuredContent.title !== 'Synthetic smoke test post') {
    throw new Error('Bundled stdio readback failed');
  }
  console.log(
    JSON.stringify({
      ok: true,
      renderedRoutes: routes.length,
      localMutation: true,
      localCsrf: true,
      mcpIdentitySeparation: true,
      bundledStdioWriteRead: true,
    }),
  );
} finally {
  if (client) await client.close();
  proxy.close();
  if (server) {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
  }
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH(FORCE)`);
  await admin.end();
}
